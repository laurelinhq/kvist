import { expect, test } from "vite-plus/test";
import {
  changes,
  compareTable,
  formatValue,
  type Results,
  summarizeRuns,
  unitOf,
} from "./results.ts";

const results = (commit: string, runs: ReadonlyArray<Record<string, number>>): Results => ({
  version: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  environment: {
    commit,
    dirty: false,
    platform: "darwin",
    release: "25",
    cpu: "M",
    cores: 8,
    memory: 1,
    power: "AC Power",
    node: "v24",
    versions: {},
  },
  options: {},
  engine: null,
  scenarios: { idle: { runs, summary: summarizeRuns(runs) } },
});

test("summarizeRuns takes the median and spread of each metric", () => {
  const summary = summarizeRuns([{ a: 10, b: 1 }, { a: 12 }, { a: 11, b: 3 }]);

  expect(summary.a).toEqual({ median: 11, min: 10, max: 12, spread: 2 / 11, runs: 3 });
  expect(summary.b?.runs).toBe(2);
});

test("a headline change is flagged only when the ranges are apart and past the noise", () => {
  const m = "memory.total";
  const before = results("a", [{ [m]: 100 }, { [m]: 102 }, { [m]: 101 }]);
  const moved = results("b", [{ [m]: 120 }, { [m]: 121 }, { [m]: 119 }]);
  const close = results("c", [{ [m]: 103 }, { [m]: 104 }, { [m]: 103 }]);
  const noisy = results("d", [{ [m]: 90 }, { [m]: 130 }, { [m]: 125 }]);
  const wide = results("e", [{ [m]: 104 }, { [m]: 130 }, { [m]: 110 }]);

  expect(changes(before, moved)[0]).toMatchObject({ flagged: true });
  expect(changes(before, moved)[0]?.change).toBeCloseTo(19 / 101, 5);
  expect(changes(before, close)[0]?.flagged).toBe(false);
  expect(changes(before, noisy)[0]?.flagged).toBe(false);
  expect(changes(before, wide)[0]?.flagged).toBe(false);
});

test("a trend metric is never flagged, and a count that leaves zero is", () => {
  const trend = changes(results("a", [{ "eld.max": 1 }]), results("b", [{ "eld.max": 9 }]));

  const leak = changes(
    results("a", [{ "webContents.delta.count": 0 }]),
    results("b", [{ "webContents.delta.count": 2 }]),
  );

  expect(trend[0]).toMatchObject({ headline: false, flagged: false });
  expect(leak[0]).toMatchObject({ change: Infinity, flagged: true });
});

test("compareTable prints one row per shared metric", () => {
  const table = compareTable(
    results("a", [{ "memory.total": 100 * 1024 * 1024 }]),
    results("b", [{ "memory.total": 150 * 1024 * 1024 }]),
  );

  expect(table).toContain("| memory.total | 100.0 MB | 150.0 MB | +50.0 % |");
  expect(table).toContain("1 of 1 headline metrics flagged");
});

test("compare shows engine changes and failed or missing scenarios even with --changed", () => {
  const a = { ...results("a", []), engine: "old" };

  const b: Results = {
    ...results("b", []),
    scenarios: {
      history: { runs: [], summary: {}, errors: ["no input"] },
      idle: { runs: [], summary: {}, traceErrors: ["write failed"] },
    },
  };

  const table = compareTable(a, b, 0.05, false);

  expect(table).toContain("Ad-block engine A: old");
  expect(table).toContain("Ad-block engine B: off");
  expect(table).toContain("Ad-block engines differ");
  expect(table).toContain("B: failed run: no input");
  expect(table).toContain("B: trace not saved: write failed");
  expect(table).toContain("A: scenario not run");
  expect(table).toContain("No comparable measurements.");
});

test("compare warns about any partial loop sample even when the median is complete", () => {
  const sample = { "loop.page.sampled.count": 2, "loop.page.unavailable.count": 0 };
  const partial = { "loop.page.sampled.count": 1, "loop.page.unavailable.count": 1 };
  const before = results("a", [sample, sample, sample]);
  const after = results("b", [sample, partial, sample]);
  const table = compareTable(before, after, 0.05, false);

  expect(table).toContain("B: Partial loop timings in 1 of 3 samples");
  expect(table).not.toContain("A: Partial loop timings");
});

test("compare distinguishes an unavailable paint probe from a missed paint", () => {
  const before = results("a", [
    { "keys.screen.unavailable.count": 0, "keys.screen.missed.count": 1 },
  ]);

  const after = results("b", [{ "keys.screen.unavailable.count": 1 }]);
  const table = compareTable(before, after, 0.05, false);

  expect(table).toContain("B: Paint probe unavailable in 1 of 1 samples");
  expect(table).not.toContain("A: Paint probe unavailable");
});

test("compare distinguishes an unavailable paint probe from a missed paint", () => {
  const before = results("a", [
    { "keys.screen.unavailable.count": 0, "keys.screen.missed.count": 1 },
  ]);

  const after = results("b", [{ "keys.screen.unavailable.count": 1 }]);
  const table = compareTable(before, after, 0.05, false);

  expect(table).toContain("B: Paint probe unavailable in 1 of 1 samples");
  expect(table).not.toContain("A: Paint probe unavailable");
});

test("units follow the metric name", () => {
  expect(unitOf("memory.chrome")).toBe("bytes");
  expect(unitOf("ipc.chrome.out.bytes")).toBe("bytes");
  expect(unitOf("tabs.count")).toBe("count");
  expect(unitOf("eld.p99")).toBe("ms");
  expect(formatValue("eld.p99", 3.14159)).toBe("3.14 ms");
});
