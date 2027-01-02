import { writeFileSync } from "node:fs";
import { Effect, Layer, ManagedRuntime } from "effect";
import { SqlClient, Statement } from "effect/sql";
import { expect, test } from "vite-plus/test";
import { BUDGETS } from "../../../tools/perf/budgets";
import { failed, judge, measured } from "../../../tools/perf/check";
import { readTab } from "../session-state";
import { BookmarksRepo } from "../services/bookmarks-repo";
import { HistoryRepo } from "../services/history-repo";
import { SessionRepo } from "../services/session-repo";
import { ZoomRepo } from "../services/zoom-repo";
import { testDatabase } from "./database";

type Repos = {
  readonly history: HistoryRepo["Service"];
  readonly bookmarks: BookmarksRepo["Service"];
  readonly session: SessionRepo["Service"];
  readonly zoom: ZoomRepo["Service"];
};

const NEEDLE = "example";

/** One call per repository member. A member that returns a stream runs no statement. */
const CALLS: Readonly<Record<string, (repos: Repos) => Effect.Effect<unknown>>> = {
  "history.record": ({ history }) =>
    history.record({ url: "https://new.example/", title: "New", visitedAt: 10 }),
  "history.search": ({ history }) => Effect.andThen(history.search(NEEDLE), history.search("ex")),
  "history.retitle": ({ history }) => history.retitle(1, "Renamed"),
  "history.recent": ({ history }) => history.recent(),
  "history.recentOrFail": ({ history }) => Effect.orDie(history.recentOrFail(32)),
  "bookmarks.add": ({ bookmarks }) =>
    bookmarks.add({ url: "https://new.example/", title: "New", createdAt: 10 }),
  "bookmarks.remove": ({ bookmarks }) => bookmarks.remove(1),
  "bookmarks.removeUrl": ({ bookmarks }) => bookmarks.removeUrl("https://a.example/"),
  "bookmarks.get": ({ bookmarks }) => bookmarks.get(1),
  "bookmarks.has": ({ bookmarks }) => bookmarks.has("https://a.example/"),
  "bookmarks.urls": ({ bookmarks }) => bookmarks.urls,
  "bookmarks.search": ({ bookmarks }) => bookmarks.search(NEEDLE),
  "bookmarks.list": ({ bookmarks }) => bookmarks.list(),
  "bookmarks.changes": () => Effect.void,
  "session.save": ({ session }) =>
    session.save(
      {
        tabs: ["https://a.example/"].map(readTab),
        activeIndex: 0,
        width: 800,
        height: 600,
        x: null,
        y: null,
        cleanExit: true,
      },
      1,
    ),
  "session.markClean": ({ session }) =>
    session.markClean({ width: 800, height: 600, x: null, y: null }),
  "session.load": ({ session }) => session.load,
  "zoom.get": ({ zoom }) => zoom.get("https://a.example"),
  "zoom.set": ({ zoom }) => zoom.set("https://a.example", 1),
  "zoom.all": ({ zoom }) => zoom.all,
};

const layer = Layer.mergeAll(
  HistoryRepo.layer,
  BookmarksRepo.layer,
  SessionRepo.layer,
  ZoomRepo.layer,
).pipe(Layer.provideMerge(testDatabase));

// SQLite labels even a constrained FTS5 MATCH as SCAN. Only M denotes a match.
const HISTORY_MATCH = /^SCAN history_fts VIRTUAL TABLE INDEX \d+:M\d+$/;

const isFullScan = (detail: string): boolean =>
  detail.startsWith("SCAN ") &&
  !detail.includes(" USING ") &&
  !HISTORY_MATCH.test(detail) &&
  !detail.startsWith("SCAN CONSTANT") &&
  !detail.startsWith("SCAN SUBQUERY");

const FIRST_WORD = /^\s*(\w+)/;
const READS_OR_WRITES = new Set(["SELECT", "UPDATE", "DELETE", "INSERT", "WITH", "REPLACE"]);

const runPlans = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const repos: Repos = {
    history: yield* HistoryRepo,
    bookmarks: yield* BookmarksRepo,
    session: yield* SessionRepo,
    zoom: yield* ZoomRepo,
  };

  for (const n of [1, 2, 3, 4]) {
    yield* repos.history.record({
      url: `https://${NEEDLE}${n}.test/`,
      title: `Page ${n}`,
      visitedAt: n,
    });
    yield* repos.bookmarks.add({
      url: `https://a${n}.example/`,
      title: `Mark ${n}`,
      createdAt: n,
    });
  }

  yield* repos.zoom.set("https://a.example", 1);

  // Exercise the retry that disables suggestions after an index failure.
  yield* sql`
    CREATE TEMP TRIGGER fail_retitle BEFORE UPDATE OF title ON history_pages BEGIN
      SELECT RAISE(ABORT, 'index write failed');
    END
  `;

  const found: Record<string, { scans: number; plans: string[] }> = {};

  for (const [name, call] of Object.entries(CALLS)) {
    const seen: Array<readonly [string, ReadonlyArray<unknown>]> = [];

    yield* call(repos).pipe(
      Effect.provideService(Statement.CurrentTransformer, (statement) =>
        Effect.sync(() => {
          seen.push(statement.compile());

          return statement;
        }),
      ),
    );

    const planned: string[] = [];
    let scans = 0;

    for (const [text, params] of seen) {
      if (!READS_OR_WRITES.has(FIRST_WORD.exec(text)?.[1]?.toUpperCase() ?? "")) continue;

      const rows = yield* sql.unsafe<{ detail: string }>(`EXPLAIN QUERY PLAN ${text}`, params);

      for (const { detail } of rows) {
        planned.push(detail);

        if (isFullScan(detail)) scans++;
      }
    }

    found[name] = { scans, plans: planned };
  }

  return found;
});

const plans = async () => {
  const runtime = ManagedRuntime.make(layer);

  try {
    return await runtime.runPromise(runPlans);
  } finally {
    await runtime.dispose();
  }
};

test("every repository member has a call here, so a new query cannot skip the gate", async () => {
  const runtime = ManagedRuntime.make(layer);

  try {
    const members = await runtime.runPromise(
      Effect.gen(function* () {
        const services = {
          history: yield* HistoryRepo,
          bookmarks: yield* BookmarksRepo,
          session: yield* SessionRepo,
          zoom: yield* ZoomRepo,
        };

        return Object.entries(services).flatMap(([service, repo]) =>
          Object.keys(repo).map((member) => `${service}.${member}`),
        );
      }),
    );

    expect(members.toSorted()).toEqual(Object.keys(CALLS).toSorted());
  } finally {
    await runtime.dispose();
  }
});

test("no repository statement scans a whole table beyond its budget", async () => {
  const found = await plans();
  const out = process.env.KVIST_QUERY_PLANS_OUT;

  if (out !== undefined) writeFileSync(out, `${JSON.stringify(found, null, 2)}\n`);

  const budgets = BUDGETS.filter((budget) => budget.kind === "query");

  expect(budgets.map((budget) => budget.statement).toSorted()).toEqual(
    Object.keys(found).toSorted(),
  );

  const verdicts = budgets.map((budget) => {
    const entry = found[budget.statement];

    return judge(
      budget,
      { platform: process.platform },
      entry === undefined ? { state: "missing" } : measured(entry.scans),
    );
  });

  expect(failed(verdicts).map((verdict) => verdict.detail)).toEqual([]);

  // Zero scans alone cannot tell an indexed query from a query we failed to capture.
  expect(found["bookmarks.get"]?.plans).toEqual(
    expect.arrayContaining([expect.stringMatching(/^SEARCH bookmarks\b/)]),
  );
  expect(found["history.search"]?.plans).toEqual(
    expect.arrayContaining([
      expect.stringMatching(HISTORY_MATCH),
      expect.stringMatching(/^SCAN p USING INDEX history_pages_recent/),
      expect.stringMatching(/^SEARCH p USING INDEX history_pages_recent/),
    ]),
  );
  expect(found["history.retitle"]?.plans).toContainEqual(
    expect.stringMatching(/^SEARCH temp\.history_index_ready\b/),
  );
  expect(found["bookmarks.search"]?.scans).toBe(1);
  expect(found["bookmarks.changes"]).toEqual({ scans: 0, plans: [] });
});
