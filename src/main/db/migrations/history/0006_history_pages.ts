import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE history_pages (
      id INTEGER PRIMARY KEY REFERENCES history(id),
      url TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      origin TEXT,
      visited_at INTEGER NOT NULL,
      visit_count INTEGER NOT NULL
    )
  `;
  yield* sql`CREATE INDEX history_pages_recent ON history_pages (visited_at DESC, id DESC)`;
  yield* sql`
    CREATE VIRTUAL TABLE history_fts USING fts5(
      url, title, content='history_pages', content_rowid='id', tokenize='trigram'
    )
  `;
});
