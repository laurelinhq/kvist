/**
 * Samples and their percentiles, for the perf probes and `tools/perf`. It
 * imports nothing, so the runner loads it under Node's type stripping.
 */

export interface Summary {
  readonly count: number;
  readonly total: number;
  readonly min: number;
  readonly max: number;
  readonly mean: number;
  readonly p50: number;
  readonly p90: number;
  readonly p99: number;
}

export const EMPTY_SUMMARY: Summary = {
  count: 0,
  total: 0,
  min: 0,
  max: 0,
  mean: 0,
  p50: 0,
  p90: 0,
  p99: 0,
};

/** The nearest-rank percentile of values sorted ascending; 0 for none. */
export function percentile(sorted: ReadonlyArray<number>, p: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length);

  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!;
}

const ascending = (values: ReadonlyArray<number>): number[] => values.toSorted((a, b) => a - b);

export const median = (values: ReadonlyArray<number>): number => percentile(ascending(values), 50);

/** How far apart the values lie, as a share of their median. */
export function spread(values: ReadonlyArray<number>): number {
  const middle = median(values);

  if (values.length < 2 || middle === 0) return 0;

  return (Math.max(...values) - Math.min(...values)) / Math.abs(middle);
}

export function summarize(values: ReadonlyArray<number>): Summary {
  if (values.length === 0) return EMPTY_SUMMARY;
  const sorted = ascending(values);
  const total = sorted.reduce((sum, value) => sum + value, 0);

  return {
    count: sorted.length,
    total,
    min: sorted[0]!,
    max: sorted.at(-1)!,
    mean: total / sorted.length,
    p50: percentile(sorted, 50),
    p90: percentile(sorted, 90),
    p99: percentile(sorted, 99),
  };
}

/**
 * Counts every sample, and keeps the latest `limit` for percentiles. Count,
 * total, min and max stay exact however many samples arrive.
 */
export interface Reservoir {
  readonly add: (value: number) => void;
  readonly summary: () => Summary;
  readonly reset: () => void;
}

export function reservoir(limit = 2048): Reservoir {
  let kept: number[] = [];
  let next = 0;
  let count = 0;
  let total = 0;
  let min = Infinity;
  let max = -Infinity;

  return {
    add: (value) => {
      count++;
      total += value;
      min = Math.min(min, value);
      max = Math.max(max, value);

      if (kept.length < limit) kept.push(value);
      else kept[next] = value;
      next = (next + 1) % limit;
    },
    summary: () => {
      if (count === 0) return EMPTY_SUMMARY;
      const recent = summarize(kept);

      return { ...recent, count, total, min, max, mean: total / count };
    },
    reset: () => {
      kept = [];
      next = 0;
      count = 0;
      total = 0;
      min = Infinity;
      max = -Infinity;
    },
  };
}
