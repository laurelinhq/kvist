import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { serialize } from "node:v8";
import { Effect, Predicate } from "effect";
import type { RpcMessage } from "effect/rpc";
import { reservoir, type Reservoir, type Summary } from "../../shared/perf/stats";
import { perfMode } from "./mode";

/**
 * Main's probes for `pnpm perf`. Each entry point returns at once outside
 * perf mode, so call sites need no guard of their own.
 */

/** Wall-clock milliseconds, as precise as the monotonic clock, and comparable across processes. */
export const epochNow = (): number => performance.timeOrigin + performance.now();

const marks = new Map<string, number>();

/** Notes when `name` first happened. Later calls keep the first time. */
export function mark(name: string): void {
  if (perfMode && !marks.has(name)) marks.set(name, epochNow());
}

/** Notes when `name` last happened. */
export function stamp(name: string): void {
  if (perfMode) marks.set(name, epochNow());
}

const timers = new Map<string, Reservoir>();

/** Adds one duration, in milliseconds, to the timer `name`. */
export function record(name: string, elapsed: number): void {
  if (!perfMode) return;
  let kept = timers.get(name);

  if (kept === undefined) {
    kept = reservoir();
    timers.set(name, kept);
  }

  kept.add(elapsed);
}

/** Runs `effect`, recording its wall time under `name`. */
export const timedEffect = <A, E, R>(
  name: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => {
  if (!perfMode) return effect;

  return Effect.suspend(() => {
    const started = performance.now();

    return effect.pipe(
      Effect.ensuring(Effect.sync(() => record(name, performance.now() - started))),
    );
  });
};

/** Wraps a synchronous function, recording each call's time under `name`. */
export function timedCall<Args extends ReadonlyArray<unknown>, A>(
  name: string,
  call: (...args: Args) => A,
): (...args: Args) => A {
  if (!perfMode) return call;

  return (...args) => {
    const started = performance.now();

    try {
      return call(...args);
    } finally {
      record(name, performance.now() - started);
    }
  };
}

const counters = new Map<string, number>();

/** Adds one to the counter `name`. */
export function count(name: string): void {
  if (perfMode) counters.set(name, (counters.get(name) ?? 0) + 1);
}

/** Most key arrivals kept between two reads. */
const KEY_LIMIT = 4096;

export interface KeyArrival {
  readonly at: number;
  readonly mode: "insert" | "normal";
}

let keys: KeyArrival[] = [];

/** Records only the mode and time of the two keys used by the paint benchmark. */
export function keyArrived(key: string): void {
  if (!perfMode || keys.length >= KEY_LIMIT) return;

  if (key === "i") keys.push({ mode: "insert", at: epochNow() });

  if (key === "Escape") keys.push({ mode: "normal", at: epochNow() });
}

let delay: ReturnType<typeof monitorEventLoopDelay> | undefined;

export const monitorMainDelay = perfMode
  ? Effect.acquireRelease(
      Effect.sync(() => {
        const monitor = monitorEventLoopDelay({ resolution: 1 });

        monitor.enable();
        delay = monitor;

        return monitor;
      }),
      (monitor) =>
        Effect.sync(() => {
          monitor.disable();
          delay = undefined;
        }),
    )
  : Effect.void;

const NS_PER_MS = 1e6;

export interface Traffic {
  messages: number;
  /** Only outgoing payloads are sized. */
  bytes?: number;
}

/** Counts per RPC message tag, by direction, for one kind of surface. */
type Channel = Record<"in" | "out", Map<string, Traffic>>;

const channels = new Map<string, Channel>();

type TransportTag = RpcMessage.FromClientEncoded["_tag"] | RpcMessage.FromServerEncoded["_tag"];

const transportTags = new Map(
  Object.keys({
    Request: true,
    Ack: true,
    Interrupt: true,
    Ping: true,
    Eof: true,
    Chunk: true,
    Exit: true,
    Defect: true,
    Pong: true,
    ClientProtocolError: true,
  } satisfies Record<TransportTag, true>).map((tag) => [tag, tag]),
);

/** Uses a fixed set of buckets so the probe never retains renderer-supplied strings. */
export function trafficTag(message: unknown): string {
  if (
    typeof message !== "object" ||
    message === null ||
    !("_tag" in message) ||
    typeof message._tag !== "string"
  ) {
    return "(untagged)";
  }

  return transportTags.get(message._tag) ?? "(unknown)";
}

/** Counts inbound messages without traversing their payloads before RPC validation. */
export function addTraffic(traffic: Traffic, direction: "in" | "out", message: unknown): void {
  traffic.messages++;

  if (direction === "out") traffic.bytes = (traffic.bytes ?? 0) + serialize(message).length;
}

const tabEvents: Traffic = { messages: 0 };

export function countTabEvents(message: RpcMessage.FromServerEncoded): void {
  if (!perfMode || !Predicate.isTagged(message, "Chunk")) return;

  for (const event of message.values) {
    if (Predicate.isTagged(event, "StateChanged") || Predicate.isTagged(event, "TabsPatched"))
      addTraffic(tabEvents, "out", event);
  }
}

/** Accounts for a message on the port of surface `label`. */
export function countMessage(label: string, direction: "in" | "out", message: unknown): void {
  if (!perfMode) return;
  let channel = channels.get(label);

  if (channel === undefined) {
    channel = { in: new Map(), out: new Map() };
    channels.set(label, channel);
  }

  const tag = trafficTag(message);
  const traffic = channel[direction].get(tag) ?? { messages: 0 };

  addTraffic(traffic, direction, message);
  channel[direction].set(tag, traffic);
}

export interface Probe {
  readonly marks: Readonly<Record<string, number>>;
  readonly eventLoopDelay: { readonly p50: number; readonly p99: number; readonly max: number };
  readonly timers: Readonly<Record<string, Summary>>;
  readonly counters: Readonly<Record<string, number>>;
  readonly keys: ReadonlyArray<KeyArrival>;
  readonly ipc: Readonly<Record<string, Record<"in" | "out", Record<string, Traffic>>>>;
  readonly heap: NodeJS.MemoryUsage;
  readonly versions: Readonly<Record<string, string>>;
}

/** What main has measured since the last reset. `reset` starts a new window; marks stay. */
export function readProbe(reset: boolean): Probe {
  const probe: Probe = {
    marks: { process: performance.timeOrigin, ...Object.fromEntries(marks) },
    eventLoopDelay:
      delay === undefined || delay.count === 0
        ? { p50: 0, p99: 0, max: 0 }
        : {
            p50: delay.percentile(50) / NS_PER_MS,
            p99: delay.percentile(99) / NS_PER_MS,
            max: delay.max / NS_PER_MS,
          },
    timers: Object.fromEntries([...timers].map(([name, kept]) => [name, kept.summary()] as const)),
    counters: {
      ...Object.fromEntries(counters),
      "tabs.events": tabEvents.messages,
      "tabs.bytes": tabEvents.bytes ?? 0,
    },
    keys,
    ipc: Object.fromEntries(
      [...channels].map(([label, channel]) => [
        label,
        { in: Object.fromEntries(channel.in), out: Object.fromEntries(channel.out) },
      ]),
    ),
    heap: process.memoryUsage(),
    versions: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      v8: process.versions.v8,
    },
  };

  if (reset) {
    delay?.reset();
    timers.clear();
    counters.clear();
    keys = [];
    channels.clear();
    tabEvents.messages = 0;
    tabEvents.bytes = 0;
  }

  return probe;
}
