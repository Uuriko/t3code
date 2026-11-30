// Run against a built reader and a Room checkout with the decision gate enabled.
// The fixture creates an isolated in-memory Hub and two synthetic Ask parties.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [dist, room] = process.argv.slice(2);
assert(dist && room && process.env.ROOM_DECISION_GATE === "1");
const load = path => import(pathToFileURL(join(resolve(room),path)));
const { chromium } = createRequire(join(resolve(room),"package.json"))("playwright");
const { RoomStore } = await load("server/store.mjs");
const { initialRoom } = await load("server/bootstrap.mjs");
const { createRoomServer } = await load("server/http.mjs");
const { openGate } = await load("packages/decision-gate/gate.mjs");
const store = new RoomStore(":memory:");
store.initialize(initialRoom());
const roomId = "commons", askId = "diff-case", revision = "a".repeat(40);
const owner = store.issueAccessKey(roomId,"owner");
function command(token,type,data) { return store.command(token,roomId,{id:randomUUID(),type,data}); }
command(owner,"member.added",{memberId:"reader",kind:"human",displayName:"Reader",permissions:[]});
const reader = store.issueAccessKey(roomId,"reader");
store.dmConsents.request(roomId,"reader","owner","Fixture diff");
store.dmConsents.decide(roomId,"owner","reader","approve");
command(reader,"message.posted",{messageId:askId,toMemberId:"owner",requestKind:"reply",body:"Check the implementation"});
const key = store.issueAccountAccessKey(store.ensureHumanAccountBinding(roomId,"reader").id);
const marker = "private-fixture-diff";
openGate(store.db,{authority:"requester",roomId,askId,requesterId:"reader",recipientId:"owner",decisionOwnerId:"reader",
  goal:"Check the implementation",revision,reviewers:[{actorId:"a",vendor:"one"},{actorId:"b",vendor:"two"}],
  fixerId:"fix",verifierId:"verify",unblocks:"Fix",originalEvidence:{diff:"diff --git a/item.txt b/item.txt\n--- a/item.txt\n+++ b/item.txt\n@@ -1 +1 @@\n-before\n+"+marker+"\n"}});
const server = createRoomServer({store});
const [normal] = server.listeners("request");
server.removeAllListeners("request");
const assets = new Set(["/room-ask.html",...(await readdir(join(dist,"room-ask-assets"))).map(f=>"/room-ask-assets/"+f)]);
server.on("request",(req,res)=>{
  const path = new URL(req.url,"http://localhost").pathname;
  if (!assets.has(path)) return normal.call(server,req,res);
  readFile(join(dist,path.slice(1))).then(bytes=>res.writeHead(200,{"content-type":path.endsWith(".html")?"text/html":path.endsWith(".css")?"text/css":"text/javascript"}).end(bytes),()=>res.writeHead(404).end());
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch();
try {
  const pages=[];
  let releaseImport;
  for(const width of [1000,390,800]){
    const page=await browser.newPage({viewport:{width,height:800}});
    const requests=[];
    page.on("request",r=>requests.push(r.url()));
    const api=page.context().request;
    const slot=await (await api.get(origin+"/api/account-session")).json();
    assert.equal((await api.post(origin+"/api/account-session",{headers:{Origin:origin,"X-CSRF-Token":slot.csrf,"X-Session-Binding":slot.sessionBinding},data:{accountAccessKey:key,expectedSessionRevision:slot.sessionRevision}})).status(),201);
    await page.goto(origin+"/room-ask.html?room=commons&decision="+askId+"&account=1");
    const control=page.getByText("Diff",{exact:true});
    await control.waitFor(); assert(!requests.some(u=>u.includes("/patch-viewer-")));
    let pendingImport;
    if (width === 800) {
      pendingImport = new Promise(arrived => {
        page.route("**/patch-viewer-*.js", async route => {
          await new Promise(release => { releaseImport = release; arrived(); });
          await route.continue();
        });
      });
    }
    await control.focus(); await page.keyboard.press("Enter");
    if (pendingImport) { await pendingImport; pages.push(page); continue; }
    await page.locator("diffs-container").getByText(marker,{exact:true}).waitFor({timeout:10000});
    assert(requests.some(u=>u.includes("/patch-viewer-")));
    assert(requests.every(u=>u.startsWith(origin+"/")));
    pages.push(page);
  }
  const revision=store.authenticate(reader,roomId).member.revision??0;
  command(owner,"member.access_changed",{memberId:"reader",expectedMemberRevision:revision,active:false,permissions:[]});
  const racing = pages.at(-1);
  const imported = racing.waitForResponse(r => r.url().includes("/patch-viewer-"));
  releaseImport(); await imported;
  await racing.getByText("This diff is unavailable.").or(racing.getByRole("alert")).first().waitFor();
  for(const page of pages){
    await page.getByRole("alert").waitFor({timeout:8000});
    assert.equal(await page.locator("diffs-container").count(),0);
    assert.equal(await page.getByText(marker,{exact:true}).count(),0);
  }
  await racing.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
  assert.equal(await racing.locator("diffs-container").count(),0);
  assert.equal(await racing.getByText(marker,{exact:true}).count(),0);
  console.log(JSON.stringify({widths:[1000,390],lazy:true,keyboard:true,nativePierreRows:true,withdrawalCleared:true,inFlightImportCleared:true}));
} finally { await browser.close();server.closeStreams();server.closeAllConnections();await new Promise(ok=>server.close(ok));store.close(); }
