import { expect, test } from "vite-plus/test";
import {
  BUDGETS,
  type Budget,
  type BundleBudget,
  type CountBudget,
  type MachineBudget,
} from "./budgets.ts";
import {
  commentTable,
  evaluate,
  failed,
  judge,
  matchMachine,
  measured,
  raisedBudgets,
  type Reading,
  readingFromResults,
  verdictTable,
} from "./check.ts";
import { type Results, summarizeRuns } from "./results.ts";

const count: CountBudget = {
  kind: "count",
  scenario: "tabs-10",
  metric: "webContents.count",
  max: 12,
  why: "chrome, overlay and ten tabs",
};

const machine: MachineBudget = {
  kind: "machine",
  machine: "macos-m1-max-64gb",
  scenario: "history-100k",
  metric: "eld.p99",
  max: 100,
  why: "test",
};

const mac = { platform: "darwin", machine: "macos-m1-max-64gb", timing: true } as const;
const linux = { platform: "linux" } as const;

test("a count at its limit is ok, and over it fails with the numbers", () => {
  expect(judge(count, linux, measured(12)).status).toBe("ok");

  const broken = judge(count, linux, measured(13));

  expect(broken.status).toBe("FAIL");
  expect(broken.detail).toContain("tabs-10/webContents.count");
  expect(broken.detail).toContain("13 against a limit of 12");
});

test("a count below its limit says it could be lowered", () => {
  expect(judge(count, linux, measured(11)).detail).toContain("could lower to 11");
});

test("a platform limit replaces max on that platform only", () => {
  const budget: CountBudget = { ...count, platforms: { linux: 14 } };

  expect(judge(budget, linux, measured(14)).status).toBe("ok");
  expect(judge(budget, mac, measured(14)).status).toBe("FAIL");
});

test("a byte budget allows its tolerance", () => {
  const budget: Budget = {
    kind: "bytes",
    scenario: "tabs-10",
    metric: "ipc.chrome.snapshot.bytes",
    max: 1000,
    tolerance: 0.05,
    why: "test",
  };

  expect(judge(budget, linux, measured(1050)).status).toBe("ok");
  expect(judge(budget, linux, measured(1051)).status).toBe("FAIL");
});

test("a bundle is flagged for room only when it sits well under its limit", () => {
  const budget: Budget = {
    kind: "bundle",
    name: "page-preload",
    source: { file: "dist/preload/page.cjs" },
    max: 10_000,
    why: "test",
  };

  expect(judge(budget, linux, measured(9_500)).detail).not.toContain("lower");
  expect(judge(budget, linux, measured(5_000)).detail).toContain("could lower");
});

test("a waiver holds until the number passes its ceiling, then until the goal is met", () => {
  const waived: Budget = { ...count, max: 10, waiver: { issue: "KVI-1", ceiling: 14 } };

  expect(judge(waived, linux, measured(14)).status).toBe("waived");
  expect(judge(waived, linux, measured(15)).status).toBe("FAIL");
  expect(judge(waived, linux, measured(10)).status).toBe("STALE");
  expect(judge(waived, linux, measured(10)).detail).toContain("KVI-1");
});

test("a machine budget gates on its machine and only reports elsewhere", () => {
  expect(judge(machine, mac, measured(101)).status).toBe("FAIL");
  expect(judge(machine, linux, measured(101)).status).toBe("report");
  expect(judge(machine, { platform: "darwin" }, measured(101)).status).toBe("report");
  expect(judge(machine, { ...mac, timing: false }, measured(101)).detail).toContain("--timing");
});

test("a run set fails only when every run is over", () => {
  expect(judge(machine, mac, measured(105, 90, 120)).status).toBe("ok");
  expect(judge(machine, mac, measured(105, 101, 120)).status).toBe("FAIL");
});

test("a waived run set stays waived until every run meets the goal", () => {
  const waived: Budget = { ...machine, waiver: { issue: "KVI-2", ceiling: 150 } };

  expect(judge(waived, mac, measured(105, 90, 120)).status).toBe("waived");
  expect(judge(waived, mac, measured(95, 90, 100)).status).toBe("STALE");
  expect(judge(waived, mac, measured(160, 155, 170)).status).toBe("FAIL");
});

test("a scenario that did not run is not a failure, a missing metric is", () => {
  const none: Reading = { state: "not run" };
  const missing: Reading = { state: "missing" };

  expect(judge(count, linux, none).status).toBe("not run");
  expect(judge(count, linux, missing).status).toBe("FAIL");
  expect(judge(machine, linux, missing).status).toBe("report");
  expect(judge(machine, mac, missing).status).toBe("FAIL");
});

test("failed lists FAIL and STALE, and the table names them", () => {
  const verdicts = evaluate(
    [count, { ...count, metric: "tab.created.count", max: 1 }],
    linux,
    (budget) => measured(budget.max + (budget === count ? 1 : 0)),
  );

  expect(failed(verdicts).map((verdict) => verdict.id)).toEqual(["tabs-10/webContents.count"]);
  expect(verdictTable(verdicts)).toContain("1 budget(s) broken");
});

test("readingFromResults tells a missing scenario from a missing metric", () => {
  const runs = [{ "webContents.count": 12 }];

  // SAFETY: readingFromResults reads only scenarios[name].summary.
  const results = {
    scenarios: { "tabs-10": { runs, summary: summarizeRuns(runs) } },
  } as unknown as Results;

  expect(readingFromResults(results, "idle", "x")).toEqual({ state: "not run" });
  expect(readingFromResults(results, "tabs-10", "x")).toEqual({ state: "missing" });
  expect(readingFromResults(results, "tabs-10", "webContents.count")).toEqual(measured(12));
});

test("matchMachine reads the platform, the CPU and the memory", () => {
  const environment = { platform: "darwin", cpu: "Apple M1 Max", memory: 64 * 2 ** 30 };

  expect(matchMachine(environment)).toBe("macos-m1-max-64gb");
  expect(matchMachine({ ...environment, memory: 32 * 2 ** 30 })).toBeUndefined();
  expect(matchMachine({ ...environment, platform: "linux" })).toBeUndefined();
});

test("allowing a full scan for an existing zero-scan query is a raise", () => {
  const current = BUDGETS.map((budget) =>
    budget.kind === "query" && budget.statement === "bookmarks.get"
      ? { ...budget, max: 1, why: "test" }
      : budget,
  );

  expect(raisedBudgets(BUDGETS, current)).toEqual([
    { id: "query/bookmarks.get", change: "max 0 → 1", why: "test" },
  ]);
});

test("dropping a platform override reports a raise if the fallback is higher", () => {
  expect(raisedBudgets([{ ...count, platforms: { linux: 10, darwin: 14 } }], [count])).toEqual([
    { id: "tabs-10/webContents.count", change: "linux 10 → 12", why: count.why },
  ]);
});

test("raisedBudgets reports a higher limit, a new waiver and a higher ceiling", () => {
  const base: ReadonlyArray<Budget> = [
    count,
    { ...machine, waiver: { issue: "KVI-2", ceiling: 150 } },
    { kind: "query", statement: "history.search", max: 0, why: "test" },
  ];

  const current: ReadonlyArray<Budget> = [
    { ...count, max: 13, why: "an overlay was added" },
    { ...machine, waiver: { issue: "KVI-2", ceiling: 160 } },
    {
      kind: "query",
      statement: "history.search",
      max: 0,
      waiver: { issue: "KVI-3", ceiling: 1 },
      why: "test",
    },
    { kind: "query", statement: "zoom.get", max: 1, why: "new budgets are not raises" },
  ];

  expect(raisedBudgets(base, current)).toEqual([
    { id: "tabs-10/webContents.count", change: "max 12 → 13", why: "an overlay was added" },
    { id: "history-100k/eld.p99", change: "waiver ceiling 150 ms → 160 ms", why: "test" },
    { id: "query/history.search", change: "waiver added for KVI-3", why: "test" },
  ]);
});

test("removing a budget reports its old reason", () => {
  expect(raisedBudgets([count], [])).toEqual([
    { id: "tabs-10/webContents.count", change: "budget removed", why: count.why },
  ]);
});

test("the approval list flags a new bundle target or reduced scenario coverage", () => {
  const bundle: BundleBudget = {
    kind: "bundle",
    name: "chrome",
    source: { entry: "index.html" },
    max: 100,
    why: "test",
  };

  expect(
    raisedBudgets(
      [bundle, count],
      [
        { ...bundle, source: { file: "dist/other.js" } },
        { ...count, timingOnly: true },
      ],
    ),
  ).toEqual([
    {
      id: "bundle/chrome",
      change: "target entry index.html → file dist/other.js",
      why: bundle.why,
    },
    { id: "tabs-10/webContents.count", change: "moved out of the default check", why: count.why },
  ]);
});

test("commentTable puts main beside the branch and lists raised budgets", () => {
  const report = (value: number) => ({
    commit: "abc",
    createdAt: "2026-01-01T00:00:00.000Z",
    platform: "linux",
    machine: null,
    verdicts: [judge(count, linux, measured(value))],
    raised: [{ id: "x", change: "max 1 → 2", why: "because" }, ...raisedBudgets([count], [])],
    runErrors: [],
  });

  const table = commentTable(report(13), report(12));

  expect(table).toContain("| tabs-10/webContents.count | 12 | 13 | +8.3 % | 12 | **FAIL** |");
  expect(table).toContain("max 1 → 2. Why: because");
  expect(table).toContain(`budget removed. Previous reason: ${count.why}`);
  expect(table).toContain("Main comparison: `abc`");
  expect(commentTable(report(12), undefined)).toContain("No saved run on main");

  const withReport = report(12);

  const reported = commentTable(
    { ...withReport, verdicts: [...withReport.verdicts, judge(machine, linux, measured(101))] },
    undefined,
  );

  expect(reported).not.toContain("history-100k/eld.p99");
  expect(reported).toContain("1 timing and memory budget(s) are not gated here");
  expect(reported).toContain("Measured commit: `abc`");

  const partial = commentTable(
    {
      ...withReport,
      verdicts: [
        ...withReport.verdicts,
        judge(machine, linux, { state: "not run" }),
        judge({ ...count, waiver: { issue: "KVI-1", ceiling: 15 } }, linux, measured(13)),
      ],
      runErrors: ["a scenario failed"],
    },
    undefined,
  );

  expect(partial).toContain("The check did not finish cleanly");
  expect(partial).toContain("1 budget(s) were not run");
  expect(partial).toContain("1 budget(s) have an active waiver");
  expect(partial).not.toContain("passed");
});

test("one run at the waiver ceiling keeps the run set waived", () => {
  const waived: Budget = { ...machine, waiver: { issue: "KVI-2", ceiling: 150 } };

  expect(judge(waived, mac, measured(155, 150, 160)).status).toBe("waived");
  expect(judge(waived, mac, measured(155, 151, 160)).status).toBe("FAIL");
});

test("the default byte tolerance applies to the platform limit and a wider tolerance is a raise", () => {
  const bytes = {
    kind: "bytes",
    scenario: "tabs-10",
    metric: "ipc.chrome.snapshot.bytes",
    max: 2000,
    platforms: { linux: 1000 },
    why: "additional snapshot data",
  } as const;

  expect(judge(bytes, linux, measured(1020)).status).toBe("ok");
  expect(judge(bytes, linux, measured(1021)).status).toBe("FAIL");
  expect(raisedBudgets([bytes], [{ ...bytes, tolerance: 0.05 }])).toEqual([
    {
      id: "tabs-10/ipc.chrome.snapshot.bytes",
      change: "tolerance 2 % → 5 %",
      why: bytes.why,
    },
  ]);
});

test("a clean zero-scan query is summarized but a missing zero-limit query still fails", () => {
  const query = { kind: "query", statement: "bookmarks.get", max: 0, why: "uses the key" } as const;
  const clean = judge(query, linux, measured(0));
  const missing = judge({ ...query, statement: "zoom.get" }, linux, { state: "missing" });

  const report = {
    commit: "pr-head",
    createdAt: "2026-01-01T00:00:00.000Z",
    platform: "linux",
    machine: null,
    verdicts: [clean, missing],
    raised: [],
    runErrors: [],
  };

  expect(clean.headroom).toBeNull();
  expect(failed(report.verdicts)).toEqual([missing]);

  const table = commentTable(report, undefined);

  expect(table).not.toContain("query/bookmarks.get");
  expect(table).toContain("1 repository statement(s) scan no whole table.");
  expect(table).toContain("| query/zoom.get |  |  |  | 0 | **FAIL** |");
});

test("the verdict table reports a stale waiver as broken and summarizes skipped scenarios", () => {
  const stale = judge({ ...count, waiver: { issue: "KVI-1", ceiling: 15 } }, linux, measured(12));
  const skipped = judge(machine, linux, { state: "not run" });
  const table = verdictTable([stale, skipped]);

  expect(failed([stale, skipped])).toEqual([stale]);
  expect(table).toContain("1 budget(s) broken:");
  expect(table).toContain("- STALE:");
  expect(table).toContain("1 budget(s) not run:");
  expect(table).not.toContain("history-100k/eld.p99");
});
