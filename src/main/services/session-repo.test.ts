import { Effect } from "effect";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { readTab, savedHistory, type WindowBounds } from "../session-state";
import { repoRunner, type RepoRunner } from "../db/test-repos";
import { SessionRepo, type SessionState } from "./session-repo";

let runner: RepoRunner<SessionRepo["Service"]>;

beforeEach(() => {
  runner = repoRunner(SessionRepo, SessionRepo.layer);
});

afterEach(() => runner.dispose());

const plant: RepoRunner<SessionRepo["Service"]>["sql"] = (statement) => runner.sql(statement);

const session = {
  save: (state: SessionState, savedAt: number) => runner.run((repo) => repo.save(state, savedAt)),
  markClean: (bounds: WindowBounds | null) => runner.run((repo) => repo.markClean(bounds)),
  load: () => runner.run((repo) => repo.load),
};

const baseState: SessionState = {
  tabs: ["https://example.com/", "https://example.org/"].map(readTab),
  activeIndex: 1,
  width: 1280,
  height: 800,
  x: 100,
  y: 50,
  cleanExit: true,
};

test("load returns null when no session has been saved", () => {
  expect(session.load()).toBeNull();
});

test("save then load round-trips the full state", () => {
  expect(session.save(baseState, 1700000000000)).toBe(true);
  expect(session.load()).toEqual(baseState);
});

test("old URL arrays and bad histories fall back per tab", () => {
  session.save(baseState, 1);
  const tabs = ["https://a/", { ...readTab("https://b/"), history: { entries: [], index: 8 } }];
  plant((sql) => sql`UPDATE session SET tabs_json = ${JSON.stringify(tabs)}`);
  expect(session.load()?.tabs).toEqual(["https://a/", "https://b/"].map(readTab));
});

test("corrupt, mismatched and oversized history are not restored", () => {
  const url = "https://a/";
  const entry = { url, title: "a" };

  for (const raw of [
    { entries: [entry], index: 1 },
    { entries: [{ ...entry, url: "https://b/" }], index: 0 },
    { entries: [entry, { url: "javascript:void(0)", title: "x" }], index: 0 },
    { entries: [{ ...entry, pageState: "!" }], index: 0 },
    { entries: [{ ...entry, pageState: "a".repeat(2 * 1024 * 1024) }], index: 0 },
  ])
    expect(savedHistory(url, raw)).toBeNull();
});

test("history survives SQLite but not diagnostic JSON", () => {
  const url = "https://a/";

  const history = savedHistory(url, {
    entries: [{ url, title: "A", pageState: "YWJj" }],
    index: 0,
  });

  expect(history).not.toBeNull();
  const tab = { ...readTab(url), title: "A", favicon: "https://a/icon", history };
  const state = { ...baseState, tabs: [tab, readTab("https://b/")] };
  expect(session.save(state, 1)).toBe(true);
  // Even an identical save must keep history, unlike a URL-only update.
  expect(session.save(state, 1)).toBe(true);
  expect(session.load()?.tabs[0]).toEqual(tab);
  expect(JSON.stringify(session.load())).not.toContain("YWJj");
});

test("older builds see URLs and cannot replay stale details on upgrade", () => {
  const rich = {
    ...baseState,
    tabs: baseState.tabs.map((tab) => ({ ...tab, title: "previous title" })),
  };

  const urls = JSON.stringify(baseState.tabs.map((tab) => tab.url));
  expect(session.save(rich, 1)).toBe(true);
  plant((sql) =>
    sql<{ tabsJson: string }>`SELECT tabs_json FROM session`.pipe(
      Effect.map((rows) => {
        expect(rows[0]?.tabsJson).toBe(urls);
      }),
    ),
  );
  plant(
    (sql) => sql`
      INSERT INTO session (id, tabs_json, active_index, width, height, saved_at)
      VALUES (1, ${urls}, 1, 1280, 800, 2)
      ON CONFLICT (id) DO UPDATE SET tabs_json = excluded.tabs_json, saved_at = excluded.saved_at
    `,
  );
  plant((sql) =>
    sql`SELECT tab_details_json FROM session`.pipe(
      Effect.map((rows) => {
        expect(rows).toEqual([{ tabDetailsJson: null }]);
      }),
    ),
  );
  expect(session.load()).toEqual(baseState);
  plant((sql) => sql`UPDATE session SET saved_at=1, tab_details_json='bad json'`);
  expect(session.load()).toEqual(baseState);
});

test("save overwrites the previous row on a second call", () => {
  expect(session.save(baseState, 1)).toBe(true);
  const next: SessionState = { ...baseState, activeIndex: 0 };
  expect(session.save(next, 2)).toBe(true);

  const loaded = session.load();
  expect(loaded?.activeIndex).toBe(0);
});

test("a session with no tabs keeps the window's place", () => {
  const empty: SessionState = { ...baseState, tabs: [], activeIndex: 0 };

  expect(session.save(empty, 1)).toBe(true);
  expect(session.load()).toEqual(empty);
  expect(session.save({ ...empty, activeIndex: 1 }, 1)).toBe(false);
});

test("save drops input with a negative activeIndex", () => {
  expect(session.save({ ...baseState, activeIndex: -1 }, 1)).toBe(false);
  expect(session.load()).toBeNull();
});

test("save drops input with zero window dimensions", () => {
  expect(session.save({ ...baseState, width: 0 }, 1)).toBe(false);
  expect(session.save({ ...baseState, height: 0 }, 1)).toBe(false);
  expect(session.load()).toBeNull();
});

test("save drops input with an empty string in the tab list", () => {
  // An empty URL would silently turn into about:blank on restore, which
  // the load side already rejects — the save side has to reject too,
  // otherwise the user gets a "no session" launch for a row they
  // thought they saved.
  const withEmpty = { ...baseState, tabs: ["https://ok.example", ""].map(readTab) };
  expect(session.save(withEmpty, 1)).toBe(false);
  expect(session.load()).toBeNull();
});

test("save drops input with activeIndex beyond tabs.length", () => {
  // Symmetric with load: a row whose activeIndex points past the tab list
  // would not survive load's range check, so the save side has to reject
  // it up front rather than plant a row that disappears on the next
  // launch.
  expect(session.save({ ...baseState, activeIndex: 5 }, 1)).toBe(false);
  expect(session.load()).toBeNull();
});

test("load returns null when the row's activeIndex is out of range", () => {
  // Bypass save() to plant a row directly: this is the failure mode that
  // matters (a corrupted row from a previous version), not a present-day
  // input bug.
  expect(session.save(baseState, 1)).toBe(true);
  plant((sql) => sql`UPDATE session SET active_index = 99`);
  expect(session.load()).toBeNull();
});

test("load returns null when the JSON column does not decode", () => {
  expect(session.save(baseState, 1)).toBe(true);
  plant((sql) => sql`UPDATE session SET tabs_json = ${"not json"}`);
  expect(session.load()).toBeNull();
});

test("load returns null when the JSON column decodes to a non-array", () => {
  expect(session.save(baseState, 1)).toBe(true);
  plant((sql) => sql`UPDATE session SET tabs_json = ${'{"not":"an array"}'}`);
  expect(session.load()).toBeNull();
});

test("load returns null when the URL list contains an empty string", () => {
  expect(session.save(baseState, 1)).toBe(true);
  plant((sql) => sql`UPDATE session SET tabs_json = ${'["https://ok.example", ""]'}`);
  expect(session.load()).toBeNull();
});

test("a state with a null position survives the round-trip", () => {
  const headless: SessionState = { ...baseState, x: null, y: null };

  expect(session.save(headless, 1)).toBe(true);
  expect(session.load()).toEqual(headless);
});

test("the clean flag round-trips, and marking a session clean keeps its tabs", () => {
  const url = "https://a/";
  const history = savedHistory(url, { entries: [{ url, title: "A" }], index: 0 });

  const crashed = {
    ...baseState,
    tabs: [{ ...readTab(url), history }],
    activeIndex: 0,
    cleanExit: false,
  };

  session.save(crashed, 1);
  expect(session.load()).toEqual(crashed);

  session.markClean(null);
  expect(session.load()).toEqual({ ...crashed, cleanExit: true });

  const moved = { width: 640, height: 480, x: null, y: 7 };
  session.save(crashed, 2);
  session.markClean(moved);
  expect(session.load()).toEqual({ ...crashed, ...moved, cleanExit: true });
});

test("marking clean without a saved session does nothing", () => {
  session.markClean(null);
  expect(session.load()).toBeNull();
});

test("a row from a build that does not know the flag counts as clean", () => {
  session.save({ ...baseState, cleanExit: false }, 1);
  plant(
    (sql) => sql`
      INSERT OR REPLACE INTO session (id, tabs_json, active_index, width, height, saved_at)
      VALUES (1, '["https://a/"]', 0, 1280, 800, 2)
    `,
  );
  expect(session.load()?.cleanExit).toBe(true);
});
