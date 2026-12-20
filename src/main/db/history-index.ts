import { Effect } from "effect";
import { Migrator, SqlClient, type SqlError } from "effect/sql";
import historyPages from "./migrations/history/0006_history_pages";

// An optional migration must not advance, or depend on, the core schema version.
const migrate = Migrator.make({})({
  table: "history_index_migrations",
  loader: Migrator.fromRecord({ "0006_history_pages": historyPages }),
});

export const historyIndexReady = (sql: SqlClient.SqlClient) =>
  Effect.map(sql`SELECT 1 FROM temp.history_index_ready WHERE id = 1`, (rows) => rows.length !== 0);

// Only this connection maintains the index. The fallback can turn off
// these triggers without allocating another page in the main database.
const installTriggers = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TEMP TRIGGER IF NOT EXISTS history_pages_insert AFTER INSERT ON main.history_pages
    WHEN EXISTS (SELECT 1 FROM temp.history_index_ready WHERE id = 1)
    BEGIN
      INSERT INTO history_fts(rowid, url, title) VALUES (NEW.id, NEW.url, NEW.title);
    END
  `;
  yield* sql`
    CREATE TEMP TRIGGER IF NOT EXISTS history_pages_update AFTER UPDATE OF id, title ON main.history_pages BEGIN
      INSERT INTO history_fts(history_fts, rowid, url, title)
        VALUES ('delete', OLD.id, OLD.url, OLD.title);
      INSERT INTO history_fts(rowid, url, title) VALUES (NEW.id, NEW.url, NEW.title);
    END
  `;
  yield* sql`
    CREATE TEMP TRIGGER IF NOT EXISTS history_visit AFTER INSERT ON main.history
    WHEN EXISTS (SELECT 1 FROM temp.history_index_ready WHERE id = 1)
    BEGIN
      INSERT INTO history_pages (id, url, title, origin, visited_at, visit_count)
        VALUES (NEW.id, NEW.url, NEW.title, NEW.origin, NEW.visited_at, 1)
        ON CONFLICT(url) DO UPDATE SET visit_count = visit_count + 1;
      UPDATE history_pages SET id = NEW.id, title = NEW.title,
        origin = NEW.origin, visited_at = NEW.visited_at
        WHERE url = NEW.url AND (visited_at, id) < (NEW.visited_at, NEW.id);
    END
  `;
  yield* sql`
    CREATE TEMP TRIGGER IF NOT EXISTS history_retitle AFTER UPDATE OF title ON main.history
    WHEN EXISTS (SELECT 1 FROM temp.history_index_ready WHERE id = 1)
    BEGIN
      UPDATE history_pages SET title = NEW.title WHERE id = NEW.id AND title <> NEW.title;
    END
  `;
});

const syncIndex = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // Visits only append. The count detects missed inserts, including older
  // timestamps. Only a change to the latest title can affect a suggestion.
  const stale = yield* sql`
    SELECT 1 WHERE
      (SELECT count(*) FROM history) <> (SELECT total(visit_count) FROM history_pages)
      OR EXISTS (
        SELECT 1 FROM history_pages p JOIN history h ON h.id = p.id WHERE h.title <> p.title
      )
  `;

  if (stale.length !== 0) {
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
  }

  yield* installTriggers;
  yield* sql`INSERT INTO temp.history_index_ready (id) VALUES (1)`;
});

export const prepareHistoryIndex = (sql: SqlClient.SqlClient) =>
  Effect.gen(function* () {
    yield* sql`CREATE TEMP TABLE IF NOT EXISTS history_index_ready (id INTEGER PRIMARY KEY)`;

    if (yield* historyIndexReady(sql)) return;

    yield* migrate;
    yield* sql.withTransaction(syncIndex);
  }).pipe(
    Effect.provideService(SqlClient.SqlClient, sql),
    Effect.catch((error) =>
      Effect.logWarning("history suggestions unavailable until the index can be rebuilt", error),
    ),
  );

// Roll back before retrying so a failed trigger cannot leave two visits.
// The retry disables indexing and search only if the log write succeeds.
export const writeHistory = <A>(
  sql: SqlClient.SqlClient,
  write: Effect.Effect<A, SqlError.SqlError>,
) =>
  sql.withTransaction(write).pipe(
    Effect.catchTag("SqlError", (error) => {
      const retry = Effect.gen(function* () {
        const removed = yield* sql`DELETE FROM temp.history_index_ready WHERE id = 1 RETURNING id`;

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
