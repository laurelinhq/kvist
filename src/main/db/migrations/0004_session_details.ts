import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Older builds still read and update tabs_json as a list of URLs.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`ALTER TABLE session ADD COLUMN tab_details_json TEXT`;
});
