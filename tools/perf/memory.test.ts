import { expect, test } from "vite-plus/test";
import { parseFootprint, parseSmapsRollup } from "./memory.ts";

test("parseFootprint reads each process and the deduplicated total", () => {
  const json = JSON.stringify({
    processes: [
      { name: "Electron", pid: 10, footprint: 2000 },
      { name: "Electron Helper", pid: 11, footprint: 500 },
      { name: "odd", pid: "12" },
    ],
    "total footprint": 2300,
  });

  const reading = parseFootprint(json);

  expect([...reading.perProcess]).toEqual([
    [10, 2000],
    [11, 500],
  ]);
  expect(reading.total).toBe(2300);
});

test("parseFootprint sums the processes when no total is given", () => {
  expect(
    parseFootprint('{"processes":[{"pid":1,"footprint":3},{"pid":2,"footprint":4}]}').total,
  ).toBe(7);
});

test("parseSmapsRollup reads Pss in bytes", () => {
  const text = [
    "55a0c-7ffd [rollup]",
    "Rss:              123456 kB",
    "Pss:               65432 kB",
    "Pss_Anon:          40000 kB",
  ].join("\n");

  expect(parseSmapsRollup(text)).toBe(65432 * 1024);
  expect(parseSmapsRollup("Rss: 1 kB")).toBeUndefined();
});
