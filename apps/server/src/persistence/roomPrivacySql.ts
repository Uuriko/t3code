// The table keeps only opaque T3 thread IDs. A rename, an unlink, or history
// trimming must not turn an already private transcript back into portable work.
const hostTitle = "room-ask-" + [8, 4, 4, 4, 12].map((n) => "[0-9a-f]".repeat(n)).join("-");
function creationMatches(payload: string) {
  return `lower(json_extract(${payload}, '$.title')) GLOB '${hostTitle}'`;
}
function hasRoomLink(payload: string) {
  return `EXISTS (SELECT 1 FROM json_each(${payload}, '$.issues') AS issue
    WHERE json_extract(issue.value, '$.tracker') = 'room')`;
}
function scrubLinks(table: string) {
  return `UPDATE ${table} SET payload_json = json_set(payload_json, '$.issues', json(
    (SELECT json_group_array(json(CASE WHEN json_extract(issue.value,'$.tracker') = 'room'
      THEN json_set(issue.value,'$.url','about:blank','$.title','Room Ask','$.displayKey','Ask')
      ELSE issue.value END)) FROM json_each(payload_json,'$.issues') AS issue)))
    WHERE instr(payload_json, '"issues"') > 0 AND json_type(payload_json,'$.issues') = 'array' AND ${hasRoomLink("payload_json")}`;
}

export const roomPrivacyMigration = [
  "CREATE TABLE room_private_threads (thread_id TEXT PRIMARY KEY) WITHOUT ROWID",
  `INSERT OR IGNORE INTO room_private_threads SELECT stream_id FROM orchestration_events
    WHERE aggregate_kind = 'thread' AND ((event_type = 'thread.created' AND ${creationMatches("payload_json")})
      OR (event_type = 'thread.issue-synced' AND ${hasRoomLink("payload_json")}))`,
  `INSERT OR IGNORE INTO room_private_threads SELECT thread_id FROM orchestration_v2_projection_threads
    WHERE ${creationMatches("payload_json")} OR ${hasRoomLink("payload_json")}`,
  `CREATE TRIGGER room_private_thread_classification AFTER INSERT ON orchestration_events
    WHEN NEW.aggregate_kind = 'thread' AND (
      (NEW.event_type = 'thread.created' AND ${creationMatches("NEW.payload_json")}) OR
      (NEW.event_type = 'thread.issue-synced' AND ${hasRoomLink("NEW.payload_json")}))
    BEGIN INSERT OR IGNORE INTO room_private_threads VALUES (NEW.stream_id); END`,
  scrubLinks("orchestration_events"),
  scrubLinks("orchestration_v2_projection_threads"),
];

// UNION deduplicates shared ancestry and terminates even for cyclic legacy rows.
export const roomProtectedThreadQuery = `
  WITH RECURSIVE ancestors(id) AS (
    VALUES (?)
    UNION SELECT json_extract(t.payload_json,'$.lineage.parentThreadId')
      FROM ancestors a JOIN orchestration_v2_projection_threads t ON t.thread_id = a.id
      WHERE json_type(t.payload_json,'$.lineage.parentThreadId') = 'text'
    UNION SELECT json_extract(t.payload_json,'$.forkedFrom.threadId')
      FROM ancestors a JOIN orchestration_v2_projection_threads t ON t.thread_id = a.id
      WHERE json_type(t.payload_json,'$.forkedFrom.threadId') = 'text'
  ) SELECT 1 AS protected FROM ancestors JOIN room_private_threads p ON p.thread_id = ancestors.id LIMIT 1`;
