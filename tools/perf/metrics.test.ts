import { expect, test } from "vite-plus/test";
import { keyToScreen, loopMetrics, medianOf, memoryMetrics, screenMetrics } from "./metrics.ts";

const summary = (count: number, total: number, max: number) => ({
  count,
  total,
  max,
  min: 0,
  mean: total / count,
  p50: 0,
  p90: 0,
  p99: 0,
});

test("keyToScreen uses the first frame showing the key's mode, within its own interval", () => {
  const { latencies, missed } = keyToScreen(
    [
      { mode: "insert", at: 100 },
      { mode: "normal", at: 200 },
      { mode: "insert", at: 300 },
    ],
    [
      { mode: "insert", beforePaint: 90, at: 102 },
      { mode: "normal", beforePaint: 105, at: 106 },
      { mode: "insert", beforePaint: 115, at: 116 },
      { mode: "normal", beforePaint: 220, at: 230 },
      { mode: "insert", beforePaint: 890, at: 900 },
    ],
  );

  expect(latencies).toEqual([16, 30]);
  expect(missed).toBe(1);
});

test("an unavailable paint probe does not report missed paints", () => {
  const keys = [{ mode: "insert", at: 100 }] as const;
  const clock = { roundTrip: 1, offset: 0 };

  expect(screenMetrics(keys, null)).toEqual({ "keys.screen.unavailable.count": 1 });
  expect(screenMetrics(keys, { clock, paints: null })).toEqual({
    "keys.screen.unavailable.count": 1,
  });
  expect(screenMetrics(keys, { clock, paints: { firstFrame: 10, frames: [] } })).toEqual({
    "keys.screen.unavailable.count": 0,
    "keys.screen.missed.count": 1,
    "clock.roundTrip": 1,
  });
});

test("memoryMetrics sums by kind and counts what it could not read", () => {
  const processes = [
    { pid: 1, type: "Browser", kind: "main", roles: [] },
    { pid: 2, type: "Tab", kind: "tab", roles: ["tab:1"] },
    { pid: 3, type: "Tab", kind: "tab", roles: ["tab:2"] },
    { pid: 4, type: "GPU", kind: "gpu", roles: [] },
  ];

  const metrics = memoryMetrics(
    processes,
    new Map([
      [1, 100],
      [2, 40],
      [3, 60],
    ]),
    190,
  );

  expect(metrics).toEqual({
    "memory.total": 190,
    "processes.count": 4,
    "memory.main": 100,
    "memory.tab": 100,
    "memory.tab.mean": 50,
    "memory.unread.count": 1,
  });
});

test("medianOf takes each metric's median across samples", () => {
  expect(medianOf([{ a: 1, b: 5 }, { a: 3 }, { a: 2, b: 7 }])).toEqual({ a: 2, b: 5 });
});

test("loopMetrics totals updates and Cmds, with every page as one loop", () => {
  const metrics = loopMetrics({
    main: {
      "update:A": summary(2, 1, 0.8),
      "cmd:X": summary(1, 5, 5),
      "dispatch:A": summary(1, 6, 6),
    },
    "page:1": { "update:B": summary(1, 2, 2) },
    "page:2": { "update:B": summary(3, 3, 1) },
    "page:3": null,
    chrome: null,
  });

  expect(metrics).toMatchObject({
    "loop.main.dispatch.total": 6,
    "loop.main.update.total": 1,
    "loop.main.cmd.total": 5,
    "loop.page.update.count": 4,
    "loop.page.update.max": 2,
    "loop.page.sampled.count": 2,
    "loop.page.unavailable.count": 1,
    "loop.chrome.sampled.count": 0,
    "loop.chrome.unavailable.count": 1,
    "loop.main.unavailable.count": 0,
  });
  expect(metrics["loop.chrome.update.count"]).toBeUndefined();
});
