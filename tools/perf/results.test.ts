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

test("a change is flagged only when the ranges are apart and past the threshold", () => {
  const before = results("a", [{ m: 100 }, { m: 102 }, { m: 101 }]);
  const moved = results("b", [{ m: 120 }, { m: 121 }, { m: 119 }]);
  const close = results("c", [{ m: 103 }, { m: 104 }, { m: 103 }]);
  const noisy = results("d", [{ m: 90 }, { m: 130 }, { m: 125 }]);

  expect(changes(before, moved)[0]).toMatchObject({ flagged: true });
  expect(changes(before, moved)[0]?.change).toBeCloseTo(19 / 101, 5);
  expect(changes(before, close)[0]?.flagged).toBe(false);
  expect(changes(before, noisy)[0]?.flagged).toBe(false);
});

test("compareTable prints one row per shared metric", () => {
  const table = compareTable(
    results("a", [{ "memory.total": 100 * 1024 * 1024 }]),
    results("b", [{ "memory.total": 150 * 1024 * 1024 }]),
  );

  expect(table).toContain("| memory.total | 100.0 MB | 150.0 MB | +50.0 % |");
  expect(table).toContain("1 of 1 metrics flagged");
});

test("units follow the metric name", () => {
  expect(unitOf("memory.chrome")).toBe("bytes");
  expect(unitOf("ipc.chrome.out.bytes")).toBe("bytes");
  expect(unitOf("tabs.count")).toBe("count");
  expect(unitOf("eld.p99")).toBe("ms");
  expect(formatValue("eld.p99", 3.14159)).toBe("3.14 ms");
});
