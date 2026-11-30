import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const [dist, roomRoot] = process.argv.slice(2);
if (!dist || !roomRoot)
  throw new Error(
    "Pass the built Room Ask entry directory and the Room checkout.",
  );
const parent = resolve(roomRoot),
  load = (file) => import(pathToFileURL(join(parent, file)));
const { chromium } = createRequire(join(parent, "package.json"))("playwright");
const { RoomStore } = await load("server/store.mjs"),
  { initialRoom } = await load("server/bootstrap.mjs");
const { createRoomServer } = await load("server/http.mjs");
const { signInFixture } = await load("scripts/auth-signin.mjs");
const allowed = new Set([
  "/room-ask.html",
  ...(await readdir(join(dist, "room-ask-assets"))).map(
    (name) => "/room-ask-assets/" + name,
  ),
]);
const mime = { html: "text/html", js: "text/javascript", css: "text/css" };
function serveStatic(path, res) {
  void readFile(join(dist, path.slice(1))).then(
    (bytes) => {
      res.writeHead(200, {
        "content-type":
          mime[path.split(".").at(-1)] ?? "application/octet-stream",
        "cache-control": "no-store",
      });
      res.end(bytes);
    },
    () => {
      res.writeHead(404);
      res.end();
    },
  );
}
const store = new RoomStore(":memory:");
store.initialize(initialRoom());
const owner = store.issueAccessKey("commons", "owner");
const command = (key, id, type, data) =>
  store.command(key, "commons", { id, type, data });
for (const [id, kind] of [
  ["worker", "agent"],
  ["visitor", "human"],
])
  command(owner, "add-" + id, "member.added", {
    memberId: id,
    displayName: id,
    kind,
    permissions: [],
  });
const worker = store.issueAccessKey("commons", "worker"),
  visitor = store.issueAccessKey("commons", "visitor");
const goal = "Check the disputed source in the disposable fixture";
command(owner, "open-test", "message.posted", {
  messageId: "sample-ask",
  toMemberId: "worker",
  requestKind: "reply",
  body: goal,
});
const request = store.room("commons").state.replyRequests["sample-ask"];
const basis = {
  requestMessageId: request.id,
  attemptId: "test-attempt",
  expectedRequestRevision: request.revision,
  contextEventId: request.contextEventId,
};
store.requestRuns.apply(worker, "commons", { ...basis, action: "claim" });
const hub = createRoomServer({ store });
const handlers = hub.listeners("request");
hub.removeAllListeners("request");
hub.on("request", (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (allowed.has(path)) serveStatic(path, res);
  else for (const handler of handlers) handler.call(hub, req, res);
});
const launcherRequests = [];
const launcher = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  launcherRequests.push({
    path,
    hasCredential: Boolean(req.headers.cookie || req.headers.authorization),
  });
  if (allowed.has(path)) serveStatic(path, res);
  else {
    res.writeHead(404);
    res.end();
  }
});
const serve = (server) =>
  new Promise((ok, fail) =>
    server.once("error", fail).listen(0, "127.0.0.1", ok),
  );
let browser;
try {
  await serve(hub);
  await serve(launcher);
  const origin = "http://127.0.0.1:" + hub.address().port;
  const other = "http://localhost:" + launcher.address().port;
  const native = origin + "/?room=commons#pr-record/message/sample-ask";
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(origin);
  await signInFixture(page, owner);
  await page.goto(other + "/room-ask.html");
  await page
    .getByLabel("Ask link")
    .fill(native.replace("?room=commons", "?room=commons&extra=unexpected"));
  await page.getByRole("button", { name: "Open Ask", exact: true }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(new URL(page.url()).origin, other);
  await page
    .getByLabel("Ask link")
    .fill(native.replace("127.0.0.1", "localhost"));
  await page.getByRole("button", { name: "Open Ask", exact: true }).click();
  await page.getByText("Use a separate hostname", { exact: false }).waitFor();
  assert.equal(new URL(page.url()).origin, other);
  await page.getByLabel("Ask link").fill(native);
  await page.getByRole("button", { name: "Open Ask", exact: true }).click();
  await page.getByText(goal, { exact: true }).waitFor();
  assert.equal(new URL(page.url()).origin, origin);
  await page.getByText("Reserved", { exact: true }).waitFor();
  store.requestRuns.apply(worker, "commons", {
    ...basis,
    action: "result_ready",
  });
  await page.getByRole("button", { name: "Refresh" }).click();
  await page
    .getByText("Result saved, awaiting delivery", { exact: true })
    .waitFor();
  await page.context().clearCookies();
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.getByText(goal, { exact: true }).count(), 0);
  const denied = await browser.newPage();
  await denied.goto(origin);
  await signInFixture(denied, visitor);
  const refused = denied.waitForResponse((res) =>
    new URL(res.url()).pathname.endsWith("/reply-context"),
  );
  await denied.goto(page.url());
  await denied.getByRole("alert").waitFor();
  const deniedStatus = (await refused).status();
  assert([403, 404].includes(deniedStatus));
  assert.equal(await denied.getByText(goal, { exact: true }).count(), 0);
  const accountKey = store.issueAccountAccessKey(store.ensureHumanAccountBinding("commons", "owner").id);
  const accountPage = await browser.newPage();
  const accountBrowser = accountPage.context().request;
  const accountSlot = await (await accountBrowser.get(origin + "/api/account-session")).json();
  const accountLogin = await accountBrowser.post(origin + "/api/account-session", {
    headers: { Origin: origin, "X-CSRF-Token": accountSlot.csrf, "X-Session-Binding": accountSlot.sessionBinding },
    data: { accountAccessKey: accountKey, expectedSessionRevision: accountSlot.sessionRevision },
  });
  assert.equal(accountLogin.status(), 201);
  await accountPage.goto(page.url());
  await accountPage.getByText(goal, { exact: true }).waitFor();
  const visitorLogin = await accountBrowser.post(origin + "/api/session", {
    headers: { Origin: origin }, data: { accessKey: visitor },
  });
  assert.equal(visitorLogin.status(), 201);
  const selectedReads = [];
  accountPage.on("request", req => {
    if (new URL(req.url()).pathname.endsWith("/reply-context"))
      selectedReads.push(req.headers()["x-project-room-auth"] ?? "room");
  });
  await accountPage.reload();
  await accountPage.getByRole("alert").waitFor();
  assert.equal(await accountPage.getByText(goal, { exact: true }).count(), 0);
  assert.deepEqual(selectedReads, ["room"]);
  await accountPage.goto(page.url().replace("?room=commons", "?room=commons&account=1"));
  await accountPage.getByText(goal, { exact: true }).waitFor();
  assert.deepEqual(selectedReads, ["room", "account"]);
  assert(
    launcherRequests.every(
      (item) => !item.hasCredential && !item.path.startsWith("/api"),
    ),
  );
  console.log(
    JSON.stringify({
      authorizedAsk: true,
      hostStates: ["working", "result_ready"],
      accountOnlyAuthorized: true,
      dualSessionDefaultDeniedWithoutFallback: true,
      explicitBoundAccountAuthorized: true,
      unrelatedSessionStatus: deniedStatus,
      revokedSessionClearedVisibleBody: true,
      sharedHostnameDifferentPortRefused: true,
      launcherReceivedCredential: false,
      launcherApiCalls: 0,
    }),
  );
} finally {
  await browser?.close();
  hub.closeStreams();
  for (const s of [launcher, hub]) {
    s.closeAllConnections();
    if (s.listening) await new Promise((ok) => s.close(ok));
  }
  store.close();
}
