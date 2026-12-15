import { describe, expect, it } from "vite-plus/test";
import { median, percentile, reservoir, spread, summarize } from "./stats";

describe("percentile", () => {
  it("takes the nearest rank", () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    expect(percentile(sorted, 50)).toBe(5);
    expect(percentile(sorted, 90)).toBe(9);
    expect(percentile(sorted, 99)).toBe(10);
    expect(percentile(sorted, 0)).toBe(1);
  });

  it("is 0 for no values", () => {
    expect(percentile([], 50)).toBe(0);
  });
});

describe("summarize", () => {
  it("sorts before it ranks", () => {
    const summary = summarize([5, 1, 3]);

    expect(summary).toMatchObject({ count: 3, total: 9, min: 1, max: 5, mean: 3, p50: 3 });
  });

  it("is all zeros for no values", () => {
    expect(summarize([]).count).toBe(0);
  });
});

describe("median and spread", () => {
  it("measures spread against the median", () => {
    expect(median([10, 12, 11])).toBe(11);
    expect(spread([10, 12, 11])).toBeCloseTo(2 / 11);
  });

  it("has no spread for one value or a zero median", () => {
    expect(spread([4])).toBe(0);
    expect(spread([0, 0, 0])).toBe(0);
  });
});

describe("reservoir", () => {
  it("keeps exact totals past its limit and ranks the latest values", () => {
    const samples = reservoir(4);

    for (const value of [100, 1, 2, 3, 4, 5]) samples.add(value);
    const summary = samples.summary();

    expect(summary).toMatchObject({ count: 6, total: 115, min: 1, max: 100 });
    expect(summary.p99).toBe(5);
  });

  it("forgets everything on reset", () => {
    const samples = reservoir();

    samples.add(3);
    samples.reset();

    expect(samples.summary().count).toBe(0);
  });
});
