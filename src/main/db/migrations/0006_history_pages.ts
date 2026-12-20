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
  yield* sql`
    INSERT INTO history_pages (id, url, title, origin, visited_at, visit_count)
    SELECT id, url, title, origin, visited_at, visits FROM (
      SELECT *, count(*) OVER (PARTITION BY url) AS visits,
             row_number() OVER (PARTITION BY url ORDER BY visited_at DESC, id DESC) AS position
      FROM history
    ) WHERE position = 1
  `;
  yield* sql`CREATE INDEX history_pages_recent ON history_pages (visited_at DESC, id DESC)`;
  yield* sql`
    CREATE VIRTUAL TABLE history_fts USING fts5(
      url, title, content='history_pages', content_rowid='id', tokenize='trigram'
    )
  `;
  yield* sql`INSERT INTO history_fts(history_fts) VALUES ('rebuild')`;

  yield* sql`
    CREATE TRIGGER history_pages_insert AFTER INSERT ON history_pages BEGIN
      INSERT INTO history_fts(rowid, url, title) VALUES (NEW.id, NEW.url, NEW.title);
    END
  `;
  yield* sql`
    CREATE TRIGGER history_pages_update AFTER UPDATE OF id, title ON history_pages BEGIN
      INSERT INTO history_fts(history_fts, rowid, url, title)
        VALUES ('delete', OLD.id, OLD.url, OLD.title);
      INSERT INTO history_fts(rowid, url, title) VALUES (NEW.id, NEW.url, NEW.title);
    END
  `;
  yield* sql`
    CREATE TRIGGER history_visit AFTER INSERT ON history BEGIN
      INSERT INTO history_pages (id, url, title, origin, visited_at, visit_count)
        VALUES (NEW.id, NEW.url, NEW.title, NEW.origin, NEW.visited_at, 1)
        ON CONFLICT(url) DO UPDATE SET visit_count = visit_count + 1;
      UPDATE history_pages SET id = NEW.id, title = NEW.title,
        origin = NEW.origin, visited_at = NEW.visited_at
        WHERE url = NEW.url AND (visited_at, id) < (NEW.visited_at, NEW.id);
    END
  `;
  yield* sql`
    CREATE TRIGGER history_retitle AFTER UPDATE OF title ON history BEGIN
      UPDATE history_pages SET title = NEW.title WHERE id = NEW.id AND title <> NEW.title;
    END
  `;
});
