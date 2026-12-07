import { Effect } from "effect";
import { SqlClient } from "effect/sql";

/** A page title renames the newest visit to its URL. */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`CREATE INDEX history_url_visited_at ON history (url, visited_at DESC, id DESC)`;
});
