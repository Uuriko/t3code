import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import {
  issueLinkPresentation,
  roomHostTitle,
  roomIssueTarget,
  containsRoomHostContext,
} from "../contracts/src/roomIssuePrivacy.ts";
import {
  roomPrivacyMigration,
  roomProtectedThreadQuery,
} from "../../apps/server/src/persistence/roomPrivacySql.ts";

const title = "room-ask-327067ec-dcb1-4e94-b539-0c16d7b47f24";
const secret = "Private fixture body";
const room = {
  tracker: "room",
  host: "room.example",
  scope: "commons",
  key: "ask-a",
  projectId: "p",
  title: secret,
  displayKey: secret,
  url: "https://room.example/private-title",
};
const linear = { ...room, tracker: "linear", title: "Unrelated ticket" };

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE orchestration_events(stream_id TEXT, aggregate_kind TEXT, event_type TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_threads(thread_id TEXT PRIMARY KEY, payload_json TEXT)`);
  const add = (id, type, value) =>
    db
      .prepare("INSERT INTO orchestration_events VALUES(?, 'thread', ?, ?)")
      .run(id, type, JSON.stringify(value));
  const set = (id, value) =>
    db
      .prepare("INSERT OR REPLACE INTO orchestration_v2_projection_threads VALUES(?,?)")
      .run(id, JSON.stringify(value));
  const protectedThread = (id) => Boolean(db.prepare(roomProtectedThreadQuery).get(id));
  return {
    db,
    add,
    set,
    protectedThread,
    migrate: () => roomPrivacyMigration.forEach((sql) => db.exec(sql)),
  };
}

test("Room link writes keep the opaque issue key and use no submitted display content", () => {
  assert.deepEqual(issueLinkPresentation(room), {
    title: "Room Ask",
    displayKey: "Ask",
    url: "about:blank",
  });
  assert.equal(
    roomIssueTarget(room),
    "https://room.example/room-ask.html?room=commons#pr-record/message/ask-a",
  );
  assert.equal(
    roomIssueTarget({ ...room, host: "roomcopy.localhost:1234" }),
    "http://roomcopy.localhost:1234/room-ask.html?room=commons#pr-record/message/ask-a",
  );
  assert.equal(
    roomIssueTarget({ ...room, host: "room.example@unexpected.example" }),
    "about:blank",
  );
  assert.deepEqual(issueLinkPresentation(linear), {
    title: linear.title,
    displayKey: linear.displayKey,
    url: linear.url,
  });
});

test("migration scrubs private title, display key and URL in projections and replay, preserving unrelated links", () => {
  const { db, add, set, migrate, protectedThread } = setup();
  try {
    const row = { id: "mixed", title: "My thread", issues: [linear, room], lineage: {} };
    add("mixed", "thread.issue-synced", row);
    add("mixed", "thread.pinned", row);
    set("mixed", row);
    add("unlinked", "thread.issue-synced", { issues: [room] });
    set("unlinked", { issues: [] });
    add("ordinary", "thread.created", { title: "Original" });
    set("ordinary", { issues: [linear] });
    migrate();
    for (const { payload_json } of db
      .prepare(
        "SELECT payload_json FROM orchestration_events WHERE stream_id='mixed' UNION ALL SELECT payload_json FROM orchestration_v2_projection_threads WHERE thread_id='mixed'",
      )
      .all()) {
      const record = JSON.parse(payload_json);
      assert.deepEqual(record.issues, [linear, { ...room, ...issueLinkPresentation(room) }]);
      assert.equal(record.title, "My thread");
    }
    assert.equal(protectedThread("mixed"), true);
    assert.equal(protectedThread("unlinked"), true);
    assert.equal(protectedThread("ordinary"), false);
  } finally {
    db.close();
  }
});

test("a later rename, unlink, fork or reload cannot erase the Room transfer fence", () => {
  const { db, add, set, migrate, protectedThread } = setup();
  try {
    migrate();
    add("host", "thread.created", { title });
    add("host", "thread.metadata-updated", { title: "Renamed" });
    set("host", { title: "Renamed" });
    set("child", { lineage: { parentThreadId: "host" } });
    set("fork", { forkedFrom: { type: "run", threadId: "child" } });
    add("linked", "thread.issue-synced", { issues: [room] });
    add("linked", "thread.issue-synced", { issues: [] });
    assert.equal(protectedThread("fork"), true);
    assert.equal(protectedThread("linked"), true);
    assert.equal(protectedThread("unknown"), false);
    assert.equal(roomHostTitle(title), true);
    assert.equal(roomHostTitle("room-ask-example"), false);
    const envelope = {
      hostInstruction: "Use the addressed Ask",
      goal: secret,
      requestMessageId: "ask",
      conversation: [],
    };
    assert.equal(containsRoomHostContext(JSON.stringify(envelope)), true);
    assert.equal(containsRoomHostContext("ordinary conversation"), false);
  } finally {
    db.close();
  }
});

test("recognizes a copied structured catch-up receipt in ordinary message and continuation encodings", () => {
  const receipt = {
    view: "catch_up",
    roomId: "commons",
    requestMessageId: "ask",
    text: "<observed-message>fixture</observed-message>",
    fullRead: { tool: "room_read_request", arguments: { requestMessageId: "ask", view: "full" } },
  };
  for (const encoded of [
    receipt,
    { structuredContent: receipt },
    { content: [{ type: "text", text: JSON.stringify(receipt) }] },
  ]) {
    assert.ok(containsRoomHostContext(JSON.stringify(encoded)));
    assert.ok(containsRoomHostContext("Receipt " + JSON.stringify(encoded) + " was returned."));
    assert.ok(
      containsRoomHostContext(
        "Attached receipt:\n```json\n" + JSON.stringify(encoded) + "\n```\nEnd.",
      ),
    );
  }
  assert.equal(
    containsRoomHostContext(JSON.stringify({ ...receipt, fullRead: { tool: "ordinary_tool" } })),
    false,
  );
});
