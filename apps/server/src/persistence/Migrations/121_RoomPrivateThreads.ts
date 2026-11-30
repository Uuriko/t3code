import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { roomPrivacyMigration } from "../roomPrivacySql.ts";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  for (const statement of roomPrivacyMigration) yield* sql.unsafe(statement);
});
