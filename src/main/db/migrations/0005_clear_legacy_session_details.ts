import { Effect } from "effect";
import { SqlClient } from "effect/sql";

// Older builds update the URL list without knowing about the saved form data.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TRIGGER clear_legacy_session_details
    AFTER UPDATE OF tabs_json, saved_at ON session
    WHEN NEW.tab_details_json IS NOT NULL AND NEW.tab_details_json IS OLD.tab_details_json
    BEGIN
      UPDATE session SET tab_details_json = NULL WHERE id = NEW.id;
    END
  `;
});
