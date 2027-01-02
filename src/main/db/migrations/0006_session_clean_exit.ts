import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Only a build that saves while running can leave an unclean row, so older rows count as clean.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`ALTER TABLE session ADD COLUMN clean_exit INTEGER NOT NULL DEFAULT 1`;
});
