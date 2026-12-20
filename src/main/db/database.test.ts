import * as NodeServices from "@effect/platform-node/NodeServices";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { describe, expect, it } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import { SqlClient } from "effect/sql";
import { databaseLayer, prepareDatabaseFile, testDatabase } from "./database";
import { historyIndexReady, prepareHistoryIndex } from "./history-index";
import init from "./migrations/0001_init";

const tables = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<{ readonly name: string }>`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name
  `;

  return rows.map((row) => row.name);
});

describe("database", () => {
  it.effect("migrations create every table", () =>
    Effect.gen(function* () {
      expect(yield* tables).toEqual(
        expect.arrayContaining([
          "bookmarks",
          "effect_sql_migrations",
          "history",
          "session",
          "history_pages",
        ]),
      );
      expect(yield* tables).not.toContain("history_index_ready");
    }).pipe(Effect.provide(testDatabase)),
  );

  it.effect("history migration indexes the latest visit and counts every visit", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      yield* init;
      yield* sql`
        INSERT INTO history (url, title, visited_at) VALUES
          ('https://a/', 'first', 10), ('https://a/', 'winner', 10),
          ('https://a/', 'older', 5), ('https://b/', 'another', 4)
      `;
      yield* prepareHistoryIndex(sql);

      expect(yield* sql`SELECT id, visit_count FROM history_pages ORDER BY id`).toEqual([
        { id: 2, visit_count: 3 },
        { id: 4, visit_count: 1 },
      ]);
      expect(yield* sql`SELECT rowid FROM history_fts WHERE history_fts MATCH 'inn'`).toEqual([
        { rowid: 2 },
      ]);
      yield* sql`
        INSERT INTO history (url, title, visited_at) VALUES
          ('https://a/', 'latest', 11), ('https://a/', 'late arrival', 7)
      `;
      expect(
        yield* sql`SELECT id, visit_count FROM history_pages WHERE url = 'https://a/'`,
      ).toEqual([{ id: 5, visit_count: 5 }]);
      expect(yield* sql`SELECT count(*) AS visits FROM history`).toEqual([{ visits: 6 }]);
    }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("a full disk during index setup leaves visits and titles writable", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      yield* init;
      yield* sql`PRAGMA max_page_count = 1`;
      yield* prepareHistoryIndex(sql);

      expect(yield* historyIndexReady(sql)).toBe(false);
      expect(yield* tables).not.toContain("history_pages");
      yield* sql`INSERT INTO history (url, title, visited_at) VALUES ('https://a/', 'A', 1)`;
      yield* sql`UPDATE history SET title = 'Recovered' WHERE id = 1`;

      yield* sql`PRAGMA max_page_count = 10000`;
      yield* prepareHistoryIndex(sql);

      expect(yield* historyIndexReady(sql)).toBe(true);
      expect(yield* sql`SELECT title FROM history_pages`).toEqual([{ title: "Recovered" }]);
    }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("a full disk during backfill leaves the database usable and the index retryable", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      yield* init;
      yield* prepareHistoryIndex(sql);
      yield* sql`DELETE FROM temp.history_index_ready`;
      yield* sql`
        INSERT INTO history (url, title, visited_at)
        VALUES ('https://a/', 'Example' || hex(zeroblob(8192)), 1)
      `;
      yield* sql`PRAGMA max_page_count = 1`;
      yield* prepareHistoryIndex(sql);

      expect(yield* historyIndexReady(sql)).toBe(false);
      expect(yield* sql`SELECT id FROM history_pages`).toEqual([]);
      yield* sql`INSERT INTO bookmarks (url, title, created_at) VALUES ('https://a/', 'A', 1)`;
      expect(yield* sql`SELECT title FROM bookmarks`).toEqual([{ title: "A" }]);

      yield* sql`PRAGMA max_page_count = 10000`;
      yield* prepareHistoryIndex(sql);

      expect(yield* historyIndexReady(sql)).toBe(true);
      expect(yield* sql`SELECT rowid FROM history_fts WHERE history_fts MATCH 'example'`).toEqual([
        { rowid: 1 },
      ]);
    }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("the session no longer keeps a tab orientation", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(session)`;

      expect(columns.map((column) => column.name)).not.toContain("orientation");
    }).pipe(Effect.provide(testDatabase)),
  );

  it.effect("a file database survives a re-open, migrations run once, and WAL is on", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped();
      const file = yield* prepareDatabaseFile(path.join(dir, "nested"));

      const open = <A, E>(effect: Effect.Effect<A, E, SqlClient.SqlClient>) =>
        Effect.provide(effect, databaseLayer(file));

      yield* open(
        Effect.flatMap(
          Effect.service(SqlClient.SqlClient),
          (sql) => sql`INSERT INTO history (url, title, visited_at) VALUES ('https://a/', 'a', 1)`,
        ),
      );

      const reopened = yield* open(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const [mode] = yield* sql<{ readonly journalMode: string }>`PRAGMA journal_mode`;

          return { rows: yield* sql`SELECT url FROM history`, mode: mode?.journalMode };
        }),
      );

      expect(reopened).toEqual({ rows: [{ url: "https://a/" }], mode: "wal" });
      expect(file.endsWith("nested/kvist.sqlite")).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("a new connection repairs a missed title even when the visit count matches", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const file = yield* prepareDatabaseFile(yield* fs.makeTempDirectoryScoped());

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;

        yield* sql`INSERT INTO history (url, title, visited_at) VALUES ('https://a/', 'Old', 1)`;
        yield* sql`DELETE FROM temp.history_index_ready`;
        yield* sql`UPDATE history SET title = 'Final' WHERE id = 1`;
        expect(yield* sql`SELECT title FROM history_pages`).toEqual([{ title: "Old" }]);
      }).pipe(Effect.provide(databaseLayer(file)));

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;

        expect(yield* historyIndexReady(sql)).toBe(true);
        expect(yield* sql`SELECT rowid FROM history_fts WHERE history_fts MATCH 'final'`).toEqual([
          { rowid: 1 },
        ]);
        expect(yield* sql`SELECT rowid FROM history_fts WHERE history_fts MATCH 'old'`).toEqual([]);
      }).pipe(Effect.provide(databaseLayer(file)));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("the Drizzle-era database is deleted rather than migrated", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped();

      for (const legacy of ["kvist.db", "kvist.db-wal", "kvist.db-shm"]) {
        yield* fs.writeFileString(path.join(dir, legacy), "old");
      }

      yield* prepareDatabaseFile(dir);
      expect(yield* fs.readDirectory(dir)).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
