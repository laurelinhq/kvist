// Turns what Kvist and the OS report into flat metrics for the results file.
import type { KeyArrival, Traffic } from "../../src/main/agent/perf.ts";
import type { ModePaint } from "../../src/shared/perf/frames.ts";
import { median, summarize, type Summary } from "../../src/shared/perf/stats.ts";
import { sleep } from "../drive/session.ts";
import type { Kvist, PerfReply, ProcessInfo } from "./kvist.ts";
import { readMemory } from "./memory.ts";
import type { Metrics } from "./results.ts";

/** Physical memory per process kind, as one sample. */
export function memoryMetrics(
  processes: ReadonlyArray<ProcessInfo>,
  perProcess: ReadonlyMap<number, number>,
  total: number,
): Metrics {
  const metrics: Metrics = { "memory.total": total, "processes.count": processes.length };
  let unread = 0;
  let tabs = 0;

  for (const process of processes) {
    const bytes = perProcess.get(process.pid);

    if (bytes === undefined) {
      unread++;
      continue;
    }

    const key = `memory.${process.kind}`;

    metrics[key] = (metrics[key] ?? 0) + bytes;

    if (process.kind === "tab") tabs++;
  }

  if (tabs > 0) metrics["memory.tab.mean"] = (metrics["memory.tab"] ?? 0) / tabs;
  metrics["memory.unread.count"] = unread;

  return metrics;
}

/** The median of each metric across samples. */
export function medianOf(samples: ReadonlyArray<Metrics>): Metrics {
  const names = new Set(samples.flatMap((sample) => Object.keys(sample)));

  return Object.fromEntries(
    [...names].map((name) => [
      name,
      median(samples.flatMap((sample) => (name in sample ? [sample[name]!] : []))),
    ]),
  );
}

export interface SampleOptions {
  /** Quiet time after the collection, before the first sample. */
  readonly quiet?: number;
  readonly samples?: number;
  readonly gap?: number;
}

/**
 * Settles, collects garbage, waits, and takes the median of a few memory
 * samples. Also reads main's and the chrome's JS heaps.
 */
export async function sampleMemory(kvist: Kvist, options: SampleOptions = {}): Promise<Metrics> {
  const { quiet = 3_000, samples = 3, gap = 1_000 } = options;

  await kvist.settle(60_000);
  await kvist.gc();
  await sleep(quiet);
  const taken: Metrics[] = [];

  for (let i = 0; i < samples; i++) {
    if (i > 0) await sleep(gap);
    const processes = await kvist.processes();
    const reading = readMemory(processes.map((process) => process.pid));

    taken.push(memoryMetrics(processes, reading.perProcess, reading.total));
  }

  const probe = await kvist.perf();

  const chromeHeap = await kvist
    .evaluate("chrome", "performance.memory?.usedJSHeapSize ?? 0")
    .catch(() => 0);

  return {
    ...medianOf(taken),
    "heap.main.used": probe.main.heap.heapUsed,
    "heap.chrome.used": Number(chromeHeap),
    "webContents.count": probe.webContents,
  };
}

/** `p50`, `p99`, `max` and `count` of a timer or loop timing, under `name`. */
export function summaryMetrics(name: string, summary: Summary | undefined): Metrics {
  if (summary === undefined || summary.count === 0) return {};

  return {
    [`${name}.p50`]: summary.p50,
    [`${name}.p99`]: summary.p99,
    [`${name}.max`]: summary.max,
    [`${name}.count`]: summary.count,
  };
}

const sumTraffic = (traffic: Readonly<Record<string, Traffic>>) =>
  Object.values(traffic).reduce<Required<Traffic>>(
    (sum, { messages, bytes }) => ({
      messages: sum.messages + messages,
      bytes: sum.bytes + (bytes ?? 0),
    }),
    { messages: 0, bytes: 0 },
  );

/** Every loop's updates and Cmds, totalled. Tab pages count as one loop, `page`. */
export function loopMetrics(loops: PerfReply["loops"]): Metrics {
  const totals = new Map<string, { count: number; total: number; max: number }>();
  const metrics: Metrics = {};

  for (const [name, timings] of Object.entries(loops)) {
    const loop = name.startsWith("page:") ? "page" : name;
    const sampled = `loop.${loop}.sampled.count`;
    const unavailable = `loop.${loop}.unavailable.count`;

    metrics[sampled] = (metrics[sampled] ?? 0) + (timings === null ? 0 : 1);
    metrics[unavailable] = (metrics[unavailable] ?? 0) + (timings === null ? 1 : 0);

    if (timings === null) continue;

    for (const [key, summary] of Object.entries(timings)) {
      const kind = key.split(":")[0];
      const id = `loop.${loop}.${kind}`;
      const sum = totals.get(id) ?? { count: 0, total: 0, max: 0 };

      totals.set(id, {
        count: sum.count + summary.count,
        total: sum.total + summary.total,
        max: Math.max(sum.max, summary.max),
      });
    }
  }

  for (const [id, { count, total, max }] of totals) {
    metrics[`${id}.total`] = total;
    metrics[`${id}.max`] = max;
    metrics[`${id}.count`] = count;
  }

  return metrics;
}

/** Main's event-loop delay, timers, counters, IPC traffic and every loop's totals. */
export function probeMetrics(perf: PerfReply): Metrics {
  const metrics: Metrics = {
    "eld.p50": perf.main.eventLoopDelay.p50,
    "eld.p99": perf.main.eventLoopDelay.p99,
    "eld.max": perf.main.eventLoopDelay.max,
    ...loopMetrics(perf.loops),
  };

  for (const [name, summary] of Object.entries(perf.main.timers)) {
    Object.assign(metrics, summaryMetrics(name, summary));
    metrics[`${name}.total`] = summary.total;
  }

  for (const [name, value] of Object.entries(perf.main.counters)) {
    metrics[name.endsWith(".bytes") ? name : `${name}.count`] = value;
  }

  for (const [label, channel] of Object.entries(perf.main.ipc)) {
    for (const direction of ["in", "out"] as const) {
      const { messages, bytes } = sumTraffic(channel[direction]);

      metrics[`ipc.${label}.${direction}.messages`] = messages;

      if (direction === "out") metrics[`ipc.${label}.out.bytes`] = bytes;
    }

    const chunks = channel.out.Chunk;

    if (chunks !== undefined) {
      metrics[`ipc.${label}.snapshot.messages`] = chunks.messages;

      if (chunks.bytes !== undefined) metrics[`ipc.${label}.snapshot.bytes`] = chunks.bytes;
    }
  }

  return metrics;
}

/**
 * Time from each toggle key to a frame that shows its mode. Do not use a
 * frame that began before the key, or one for a later key.
 */
export interface KeyLatencies {
  readonly latencies: ReadonlyArray<number>;
  readonly missed: number;
}

export function keyToScreen(
  keys: ReadonlyArray<KeyArrival>,
  frames: ReadonlyArray<ModePaint>,
  limit = 500,
): KeyLatencies {
  const sorted = [...frames].sort((a, b) => a.at - b.at);
  const latencies: number[] = [];
  let missed = 0;

  for (const [index, { mode, at }] of keys.entries()) {
    const next = keys[index + 1]?.at ?? Infinity;

    const frame = sorted.find(
      (paint) => paint.mode === mode && paint.beforePaint >= at && paint.beforePaint < next,
    );

    if (frame === undefined || frame.at - at > limit) missed++;
    else latencies.push(frame.at - at);
  }

  return { latencies, missed };
}

export interface ChromePaints {
  readonly firstFrame: number | null;
  readonly frames: ReadonlyArray<ModePaint>;
}

/** The chrome's paints, moved onto main's clock so they compare with main's marks and keys. */
export function chromePaints(reading: PerfReply["frames"]): ChromePaints | null {
  if (reading === null || reading.paints === null || !Number.isFinite(reading.clock.roundTrip)) {
    return null;
  }

  const {
    paints,
    clock: { offset },
  } = reading;

  return {
    firstFrame: paints.firstFrame === null ? null : paints.firstFrame - offset,
    frames: paints.frames.map(({ mode, beforePaint, at }) => ({
      mode,
      beforePaint: beforePaint - offset,
      at: at - offset,
    })),
  };
}

/** A working probe can miss paints; an unavailable probe cannot tell us whether they happened. */
export function screenMetrics(
  keys: ReadonlyArray<KeyArrival>,
  reading: PerfReply["frames"],
): Metrics {
  const paints = chromePaints(reading);

  if (paints === null || reading === null) return { "keys.screen.unavailable.count": 1 };
  const { latencies, missed } = keyToScreen(keys, paints.frames);

  return {
    ...summaryMetrics("keys.screen", summarize(latencies)),
    "keys.screen.unavailable.count": 0,
    "keys.screen.missed.count": missed,
    "clock.roundTrip": reading.clock.roundTrip,
  };
}
