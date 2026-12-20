import { Effect } from "effect";
import type { SqlClient, SqlError } from "effect/sql";

export const historyIndexReady = (sql: SqlClient.SqlClient) =>
  Effect.map(sql`SELECT 1 FROM history_index_ready WHERE id = 1`, (rows) => rows.length !== 0);

// Backfill can take more space than the visit log. Run it outside the
// migration transaction so a full disk cannot block access to other data.
export const prepareHistoryIndex = (sql: SqlClient.SqlClient) =>
  Effect.gen(function* () {
    if (yield* historyIndexReady(sql)) return;

    const rebuild = Effect.gen(function* () {
      yield* sql`DELETE FROM history_pages`;
      yield* sql`
        INSERT INTO history_pages (id, url, title, origin, visited_at, visit_count)
        SELECT id, url, title, origin, visited_at, visits FROM (
          SELECT *, count(*) OVER (PARTITION BY url) AS visits,
                 row_number() OVER (PARTITION BY url ORDER BY visited_at DESC, id DESC) AS position
          FROM history
        ) WHERE position = 1
      `;
      yield* sql`INSERT INTO history_fts(history_fts) VALUES ('rebuild')`;
      yield* sql`INSERT INTO history_index_ready (id) VALUES (1)`;
    });

    yield* sql
      .withTransaction(rebuild)
      .pipe(
        Effect.catchTag("SqlError", (error) =>
          Effect.logWarning(
            "history suggestions unavailable until the index can be rebuilt",
            error,
          ),
        ),
      );
  });

// Roll back before retrying so a failed trigger cannot leave two visits.
// The retry disables indexing and search only if the log write succeeds.
export const writeHistory = <A>(
  sql: SqlClient.SqlClient,
  write: Effect.Effect<A, SqlError.SqlError>,
) =>
  sql.withTransaction(write).pipe(
    Effect.catchTag("SqlError", (error) => {
      const retry = Effect.gen(function* () {
        const removed = yield* sql`DELETE FROM history_index_ready WHERE id = 1 RETURNING id`;

        if (removed.length === 0) return yield* Effect.fail(error);

        return yield* write;
      });

      return sql
        .withTransaction(retry)
        .pipe(
          Effect.tap(() => Effect.logWarning("history saved without updating suggestions", error)),
        );
    }),
  );
