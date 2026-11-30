import assert from "node:assert/strict";
import test from "node:test";
import {
  askViewUrl, parseWorkLink, workUrl,
  parseRoomAskLink,
  supportsRoomDestination,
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
  const explicit = original.replace("?room=commons", "?room=commons&account=1");
  assert.equal(askViewUrl(parseRoomAskLink(explicit), true).href, explicit);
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
    "https://room.example/?room=commons&account=1&account=1#pr-record/message/id",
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

test("cookie isolation requires the same trusted origin or distinct hostnames", () => {
  const launcher = new URL("https://host.example:4443");
  assert(
    supportsRoomDestination(launcher, new URL("https://host.example:4443")),
  );
  assert(
    supportsRoomDestination(launcher, new URL("https://hub.example:4443")),
  );
  assert(!supportsRoomDestination(launcher, new URL("https://host.example")));
  assert(
    !supportsRoomDestination(launcher, new URL("http://host.example.:4443")),
  );
});

test("Work and legacy Needs-you links select distinct lists and share one decision URL", () => {
  const scope = { origin: "https://room.example", room: "commons", account: true };
  const work = workUrl(scope);
  const needs = workUrl({ ...scope, needsYou: true });
  assert.equal(parseWorkLink(work.href).needsYou, false);
  assert.equal(parseWorkLink(needs.href).needsYou, true);
  assert.equal(workUrl(parseWorkLink(needs.href), "decision-1").href, workUrl(scope, "decision-1").href);
  assert.equal(parseWorkLink(needs.href + "&needsYou=1"), null);
  assert.equal(parseWorkLink(needs.href + "&token=private"), null);
});
