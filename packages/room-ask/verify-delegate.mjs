// Run against a built reader and a Room checkout with the decision gate enabled.
// The fixture creates an isolated in-memory Hub and two synthetic Ask parties.
import assert from "node:assert/strict";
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
const { linkWithProof } = await load("tests/helpers/link-with-proof.mjs");
const {setTier} = await load("server/autonomy-tiers.mjs");
let now=Date.now();
const store = new RoomStore(":memory:",{now:()=>now});
const secrets = new Map();
store.initialize(initialRoom());
const roomId = "commons", owner = store.issueAccessKey(roomId,"owner");
function agent(name,vendor) {
  const identity = store.identities.create(name);
  linkWithProof(store,owner,roomId,identity,{displayName:name,permissions:[]});
  setTier(store.db,roomId,identity.identityId,"t2_standard",{updatedBy:"owner",nowMs:now});
  secrets.set(identity.identityId,identity.secret);
  return {memberId:identity.identityId,vendor};
}
const team = {primary:agent("Primary","one"),builder:agent("Builder","one"),reviewers:[agent("Review A","one"),agent("Review B","two")],standby:agent("Standby","three"),fixer:agent("Fixer","one"),verifier:agent("Verifier","two")};
process.env.ROOM_DECISION_TEAMS = JSON.stringify({commons:team});
store.dmConsents.request(roomId,"owner",team.primary.memberId,"Fixture delegation");
store.dmConsents.decide(roomId,team.primary.memberId,"owner","approve");
const key = store.issueAccountAccessKey(store.ensureHumanAccountBinding(roomId,"owner").id);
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
  const page = await browser.newPage();
  const api=page.context().request;
    const slot=await (await api.get(origin+"/api/account-session")).json();
    assert.equal((await api.post(origin+"/api/account-session",{headers:{Origin:origin,"X-CSRF-Token":slot.csrf,"X-Session-Binding":slot.sessionBinding},data:{accountAccessKey:key,expectedSessionRevision:slot.sessionRevision}})).status(),201);
  await page.goto(origin+"/room-ask.html?room=commons&account=1");
  await page.getByText("Delegate an Ask",{exact:true}).click();
  await page.getByLabel("What should the team do?").fill("Fix the copied example");
  await page.getByLabel("What would settle it?").fill("The example passes");
  await page.getByLabel("Git revision").fill("b".repeat(40));
  await page.getByLabel("Shared evidence").fill("The example failed");
  // Change the configured audience after preview and before the first submit.
  const other = agent("Other standby","three");
  process.env.ROOM_DECISION_TEAMS = JSON.stringify({commons:{...team,standby:other}});
  const refused = page.waitForResponse(r => r.url().endsWith("/decision-delegations") && r.request().method()==="POST");
  await page.getByRole("button",{name:"Delegate",exact:true}).click();
  assert.equal((await refused).status(),409);
  await page.getByText("Other standby (three)",{exact:false}).last().waitFor();
  assert.equal(store.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='decision_delegations'").get(),undefined);
  const receipts = [];
  await page.route("**/decision-delegations",async route=>{
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    receipts.push(await response.json());
    if (receipts.length === 1) return route.abort("failed");
    await route.fulfill({response});
  });
  await page.getByRole("button",{name:"Delegate",exact:true}).click();
  await page.getByText("Delivery unconfirmed.",{exact:false}).waitFor();
  await page.getByRole("button",{name:"Retry same Ask"}).click();
  await page.getByRole("heading",{name:"Fix the copied example"}).waitFor();
  assert.equal(receipts.length,2);
  assert.equal(receipts[0].duplicate,false);
  assert.deepEqual(receipts[1],{askId:receipts[0].askId,duplicate:true});
  assert.equal(new URL(page.url()).searchParams.get("decision"),receipts[0].askId);
  const advance=async()=>{
    const response=await fetch(origin+"/api/rooms/commons/decision-gates/"+receipts[0].askId+"/assignments",{method:"POST",
      headers:{authorization:"Bearer "+secrets.get(team.primary.memberId),"content-type":"application/json"},
      body:JSON.stringify({action:"advance",expectedRevision:"b".repeat(40)})});
    assert.equal(response.status,200,await response.clone().text());
    return response.json();
  };
  const jobs=(await advance()).assignments;
  const assignments=page.getByRole("region",{name:"Assignments"});
  await assignments.getByText("builder · one · pending").waitFor();
  for (const seat of [team.builder,team.reviewers[0]]) {
    const job=jobs.find(row=>row.memberId===seat.memberId);
    store.command(secrets.get(seat.memberId),roomId,{id:"work-"+job.askId,type:"reply_request.progressed",
      data:{requestMessageId:job.askId,expectedRequestRevision:0,progress:"working"}});
  }
  now+=10001;
  await advance();
  await assignments.getByText("builder · one · active").waitFor();
  await assignments.getByText("reviewer · two · unresponsive").waitFor();
  await assignments.getByText("Other standby",{exact:true}).waitFor();
  console.log(JSON.stringify({browserDelegated:true,lostConfirmation:true,oneOriginalAsk:true,changedAudienceRefused:true,requesterSawActiveAndFallback:true}));
} finally { await browser.close();server.closeStreams();server.closeAllConnections();await new Promise(ok=>server.close(ok));store.close(); }
