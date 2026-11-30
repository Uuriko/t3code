import assert from "node:assert/strict";
import test from "node:test";
import {
  askViewUrl,
  parseRoomAskLink,
} from "../../apps/web/src/room-ask/link.ts";

test("links keep the exact Room, Ask and origin", () => {
  const original =
    "https://room.example/?room=commons#pr-record/message/case-1";
  const selected = parseRoomAskLink(original);
  assert.deepEqual(selected, {
    origin: "https://room.example",
    room: "commons",
    ask: "case-1",
  });
  assert.equal(askViewUrl(selected, true).href, original);
  assert.deepEqual(parseRoomAskLink(askViewUrl(selected).href), selected);
  assert(
    parseRoomAskLink(
      original.replace("https://room.example", "http://localhost:8181"),
    ),
  );
});

test("reject credential-bearing, ambiguous, unrelated and unsafe targets", () => {
  for (const url of [
    "https://name:secret@room.example/?room=commons#pr-record/message/id",
    "https://room.example/?room=commons&token=x#pr-record/message/id",
    "https://room.example/?room=one&room=two#pr-record/message/id",
    "https://room.example/?room=commons#pr-record/message/%2f",
    "https://room.example/?room=commons#pr-record/work/id",
    "http://room.example/?room=commons#pr-record/message/id",
    "file:///Users/test/?room=commons#pr-record/message/id",
    "https://room.example/other?room=commons#pr-record/message/id",
  ])
    assert.equal(parseRoomAskLink(url), null);
});
