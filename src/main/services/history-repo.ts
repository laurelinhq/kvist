import { Context, Effect, Layer, Schema } from "effect";
import { SqlClient, type SqlError, SqlSchema } from "effect/sql";
import { originOf } from "../../shared/url";
import { historyIndexReady, writeHistory } from "../db/history-index";
import { clampLimit, DEFAULT_LIMIT, escapeLike } from "../db/query";
import { epochMillis, nonEmptyString, parse, urlString } from "../db/validation";
import { errorPageTarget } from "../error-page";

export const HistoryRow = Schema.Struct({
  id: Schema.Int,
  url: Schema.String,
  title: Schema.String,
  origin: Schema.NullOr(Schema.String),
  visitedAt: Schema.Int,
});

export type HistoryRow = typeof HistoryRow.Type;

const RecordInput = Schema.Struct({
  url: urlString,
  title: nonEmptyString,
  visitedAt: epochMillis,
});

export type RecordInput = typeof RecordInput.Type;

const Search = Schema.Struct({ pattern: Schema.String, limit: Schema.Int });
const HAS_TRIGRAM = /^.../su;
const RECENT_WINDOW = 256;

export class HistoryRepo extends Context.Service<
  HistoryRepo,
  {
    /**
     * Appends one visit and returns its id, or null: error-page wrappers,
     * opaque origins (`data:`, `blob:`) and invalid input are skipped on
     * purpose, because they have no place in a URL search.
     */
    readonly record: (input: RecordInput) => Effect.Effect<number | null>;
    /** Names a visit that was recorded before its page had a title. */
    readonly retitle: (id: number, title: string) => Effect.Effect<void>;
    /**
     * Matches the URL or its latest title by literal substring, newest first.
     */
    readonly search: (pattern: string, limit?: number) => Effect.Effect<ReadonlyArray<HistoryRow>>;
    readonly recent: (limit?: number) => Effect.Effect<ReadonlyArray<HistoryRow>>;
    readonly recentOrFail: (
      limit?: number,
    ) => Effect.Effect<ReadonlyArray<HistoryRow>, SqlError.SqlError | Schema.SchemaError>;
  }
>()("kvist/HistoryRepo") {
  static layer = Layer.effect(
    HistoryRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const columns = sql`id, url, title, origin, visited_at`;

      const searchRows = SqlSchema.findAll({
        Request: Search,
        Result: HistoryRow,
        execute: ({ pattern, limit }) => {
          const like = `%${escapeLike(pattern)}%`;
          const matches = sql`(p.url LIKE ${like} ESCAPE '\\' OR p.title LIKE ${like} ESCAPE '\\')`;
          const indexed = HAS_TRIGRAM.test(pattern);

          // Common terms can match every URL. A full list from the newest
          // pages is already final. Shorter terms cannot use FTS5 at all.
          const window = indexed
            ? sql`AND (p.visited_at, p.id) >= (
                SELECT visited_at, id FROM history_pages
                ORDER BY visited_at DESC, id DESC LIMIT 1 OFFSET ${RECENT_WINDOW - 1}
              )`
            : sql``;

          return Effect.gen(function* () {
            if (!(yield* historyIndexReady(sql))) return [];

            const recent = yield* sql`
              SELECT ${columns} FROM history_pages p
              WHERE ${matches} ${window}
              ORDER BY visited_at DESC, id DESC LIMIT ${limit}
            `;

            if (!indexed || recent.length === limit) return recent;

            // MATCH folds more Unicode characters than LIKE. Recheck candidates
            // so results do not depend on which index supplied them.
            const phrase = `"${pattern.replaceAll('"', '""')}"`;

            return yield* sql`
              SELECT p.id, p.url, p.title, p.origin, p.visited_at
              FROM history_fts JOIN history_pages p ON p.id = history_fts.rowid
              WHERE history_fts MATCH ${phrase} AND ${matches}
              ORDER BY p.visited_at DESC, p.id DESC LIMIT ${limit}
            `;
          });
        },
      });

      const recentRows = SqlSchema.findAll({
        Request: Schema.Int,
        Result: HistoryRow,
        execute: (limit) =>
          sql`SELECT ${columns} FROM history ORDER BY visited_at DESC, id DESC LIMIT ${limit}`,
      });

      const recentOrFail = (limit = DEFAULT_LIMIT) => recentRows(clampLimit(limit));

      const orNothing = <A>(effect: Effect.Effect<ReadonlyArray<A>, unknown>) =>
        effect.pipe(
          Effect.catchCause((cause) =>
            Effect.as(Effect.logError("history query failed", cause), []),
          ),
        );

      return {
        record: (input) => {
          const validated = parse(RecordInput, input);

          if (validated.problem !== undefined) return Effect.succeed(null);
          const { url, title, visitedAt } = validated.value;
          const origin = originOf(url);

          if (origin === null || errorPageTarget(url) !== null) return Effect.succeed(null);

          const insert = sql<{ id: number }>`
            INSERT INTO history ${sql.insert({ url, title, origin, visitedAt })} RETURNING id
          `;

          return writeHistory(sql, insert).pipe(
            Effect.map((rows) => rows[0]?.id ?? null),
            Effect.catchCause((cause) =>
              Effect.as(Effect.logError("could not record a visit", cause), null),
            ),
          );
        },
        retitle: (id, title) => {
          if (parse(nonEmptyString, title).problem !== undefined) return Effect.void;

          return writeHistory(sql, sql`UPDATE history SET title = ${title} WHERE id = ${id}`).pipe(
            Effect.asVoid,
            Effect.catchCause((cause) => Effect.logError("could not retitle a visit", cause)),
          );
        },
        search: (pattern, limit = DEFAULT_LIMIT) => {
          if (parse(nonEmptyString, pattern).problem !== undefined) return Effect.succeed([]);

          return orNothing(searchRows({ pattern, limit: clampLimit(limit) }));
        },
        recentOrFail,
        recent: (limit) => orNothing(recentOrFail(limit)),
      };
    }),
  );
}
