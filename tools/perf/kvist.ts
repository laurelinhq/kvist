// One isolated Kvist in perf mode, with the calls scenarios make on it.
import { copyFileSync, statSync } from "node:fs";
import { Schema } from "effect";
import type { KeyArrival, Traffic } from "../../src/main/agent/perf.ts";
import { AdblockStatus, Request, tracePathForSocket } from "../../src/main/agent/protocol.ts";
import type { ModePaint } from "../../src/shared/perf/frames.ts";
import type { Summary } from "../../src/shared/perf/stats.ts";
import {
  launch,
  LaunchNeedsCleanup,
  type Session,
  sendTo,
  shutdown,
  sleep,
} from "../drive/session.ts";
import type { Site } from "./server.ts";

const R = Request.cases;

/** Electron switches for every perf launch: `gc()` in main and exact JS heap sizes in renderers. */
const ELECTRON_ARGS = ["--js-flags=--expose-gc", "--enable-precise-memory-info"];

function reportCleanupFailure(error: Error): void {
  process.stderr.write(`perf: could not stop Kvist: ${error.message}\n`);
}

export interface ProcessInfo {
  readonly pid: number;
  readonly type: string;
  readonly kind: string;
  readonly roles: ReadonlyArray<string>;
}

/** What the bridge's `Perf` request answers (`src/main/agent/bridge.ts`). */
export interface PerfReply {
  readonly at: number;
  readonly webContents: number;
  readonly main: {
    readonly marks: Readonly<Record<string, number>>;
    readonly eventLoopDelay: { readonly p50: number; readonly p99: number; readonly max: number };
    readonly timers: Readonly<Record<string, Summary>>;
    readonly counters: Readonly<Record<string, number>>;
    readonly keys: ReadonlyArray<KeyArrival>;
    readonly ipc: Readonly<Record<string, Record<"in" | "out", Record<string, Traffic>>>>;
    readonly heap: { readonly heapUsed: number; readonly rss: number };
    readonly versions: Readonly<Record<string, string>>;
  };
  readonly loops: Readonly<Record<string, Readonly<Record<string, Summary>> | null>>;
  readonly frames: {
    readonly paints: {
      readonly firstFrame: number | null;
      readonly frames: ReadonlyArray<ModePaint>;
    } | null;
    /** How far the chrome's clock runs ahead of main's. */
    readonly clock: { readonly roundTrip: number; readonly offset: number };
  } | null;
}

export interface KvistOptions {
  readonly config: string;
  /** Hash required of the active blocker, or null when blocking must be off. */
  readonly expectedEngineHash?: string | null;
  /** Writes into a new profile before Electron starts. */
  readonly seed?: (dir: string) => void;
  /** Where to save a Chromium trace of each launch; none when undefined. */
  readonly trace?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly traceFailed?: (message: string) => void;
  readonly traceSaved?: (path: string) => void;
}

export class Kvist {
  readonly site: Site;
  #session: Session;
  readonly #options: KvistOptions;
  #tracing = false;
  #launches = 1;

  private constructor(site: Site, session: Session, options: KvistOptions) {
    this.site = site;
    this.#session = session;
    this.#options = options;
  }

  static async launch(site: Site, options: KvistOptions): Promise<Kvist> {
    const session = await launch({
      config: options.config,
      args: ELECTRON_ARGS,
      perf: true,
      seed: options.seed,
      signal: options.signal,
    }).catch(async (error: Error) => {
      if (error instanceof LaunchNeedsCleanup) {
        await shutdown(error.session).catch(reportCleanupFailure);
      }

      throw error;
    });

    const kvist = new Kvist(site, session, options);

    try {
      await kvist.#verifyEngine();
      await kvist.#startTrace();
    } catch (error) {
      await kvist.stop().catch(reportCleanupFailure);
      throw error;
    }

    return kvist;
  }

  get dir(): string {
    return this.#session.dir;
  }

  send(body: Request, timeout?: number): Promise<unknown> {
    return sendTo(this.#session, body, timeout, this.#options.signal);
  }

  url(path: string): string {
    return `${this.site.origin}${path}`;
  }

  async state(loop: string, path?: string): Promise<unknown> {
    return this.send(R.State.make(path === undefined ? { loop } : { loop, path }));
  }

  async dispatch(loop: string, msg: Readonly<Record<string, unknown>>): Promise<void> {
    await this.send(R.Dispatch.make({ loop, msg }));
  }

  /** Opens `path` on the local site and returns the new tab's id. */
  async openTab(path: string, background = false): Promise<number> {
    const id = Number(await this.state("main", "tabs.nextId"));

    await this.dispatch("main", {
      _tag: "TabOpenRequested",
      url: this.url(path),
      background,
      origin: null,
      opener: null,
    });

    return id;
  }

  /** Runs a `:` line, as the command line would. */
  async command(line: string): Promise<void> {
    await this.dispatch("chrome", {
      _tag: "IntentSent",
      intent: { _tag: "CommandEntered", line },
    });
  }

  async cancelSetup(): Promise<void> {
    await this.dispatch("main", { _tag: "SetupCancelled" });
  }

  async closeTab(id: number): Promise<void> {
    await this.dispatch("main", { _tag: "TabCloseRequested", id });
  }

  async keys(keys: string, target?: string): Promise<void> {
    await this.send(R.Keys.make(target === undefined ? { keys } : { target, keys }));
  }

  async settle(timeout = 30_000): Promise<void> {
    await this.send(R.Settle.make({ timeout }), timeout + 5_000);
  }

  evaluate(target: string, js: string): Promise<unknown> {
    return this.send(R.Eval.make({ target, js }));
  }

  async perf(reset = false): Promise<PerfReply> {
    // SAFETY: the bridge answers `Perf` with this structure; see `perf` in bridge.ts.
    return (await this.send(R.Perf.make({ reset }))) as PerfReply;
  }

  async processes(): Promise<ReadonlyArray<ProcessInfo>> {
    // SAFETY: the bridge answers `Processes` with `ProcessInfo`s; see `measure.ts`.
    return (await this.send(R.Processes.make({}))) as ReadonlyArray<ProcessInfo>;
  }

  async adblockStatus(): Promise<AdblockStatus> {
    return Schema.decodeUnknownSync(AdblockStatus)(await this.send(R.Adblock.make({})));
  }

  async #verifyEngine(): Promise<void> {
    const expected = this.#options.expectedEngineHash;

    if (expected === undefined) return;
    const { enabled, engineHash } = await this.adblockStatus();

    if (expected === null) {
      if (enabled) throw new Error("ad blocking is on, but this run requires it off");

      return;
    }

    if (!enabled || engineHash !== expected) {
      throw new Error(
        "Kvist did not attach the pinned ad-block engine; delete .perf/cache/adblocker-engine.bin to refresh it",
      );
    }
  }

  async gc(): Promise<void> {
    await this.send(R.Gc.make({}));
  }

  /** Polls `check` until it answers true, every `every` ms, for up to `timeout` ms. */
  async until(check: () => Promise<boolean>, timeout = 10_000, every = 50): Promise<void> {
    return pollUntil(check, timeout, every, this.#options.signal);
  }

  /** Quits, then starts again in the same profile, after `seed` writes into it. */
  async relaunch(seed?: (dir: string) => void): Promise<void> {
    await this.#stopTrace();
    this.#session = await launch({
      reuse: this.#session,
      args: ELECTRON_ARGS,
      perf: true,
      seed,
      signal: this.#options.signal,
    }).catch((error: Error) => {
      if (error instanceof LaunchNeedsCleanup) this.#session = error.session;
      throw error;
    });
    this.#launches++;
    await this.#verifyEngine();
    await this.#startTrace();
  }

  async stop(): Promise<void> {
    try {
      await this.#stopTrace();
    } finally {
      await shutdown(this.#session);
    }
  }

  async #startTrace(): Promise<void> {
    if (this.#options.trace === undefined) return;
    await this.send(R.Trace.make({ action: "start" }));
    this.#tracing = true;
  }

  async #stopTrace(): Promise<void> {
    const trace = this.#options.trace;

    if (!this.#tracing || trace === undefined) return;
    this.#tracing = false;
    const path = trace.replace(/\.pftrace$/, `-${this.#launches}.pftrace`);

    try {
      await this.send(R.Trace.make({ action: "stop" }), 120_000);
      const source = tracePathForSocket(this.#session.socket);
      const file = statSync(source, { throwIfNoEntry: false });

      // Electron can resolve stopRecording even when it could not write the file.
      if (file?.isFile() !== true || file.size === 0) throw new Error("no trace file written");
      copyFileSync(source, path);
      this.#options.traceSaved?.(path);
    } catch (error) {
      this.#options.traceFailed?.(`${path}: ${String(error)}`);
    }
  }
}

export const epochNow = (): number => performance.timeOrigin + performance.now();

/** Align a remote paint clock with the runner's clock. The shortest round limits the error. */
export async function calibrateClock(read: () => Promise<unknown>, now = epochNow) {
  let best = { roundTrip: Infinity, offset: 0 };

  for (let i = 0; i < 5; i++) {
    const sent = now();
    const remote = await read();
    const received = now();
    const roundTrip = received - sent;

    if (typeof remote === "number" && Number.isFinite(remote) && roundTrip < best.roundTrip) {
      best = { roundTrip, offset: remote - (sent + received) / 2 };
    }
  }

  if (!Number.isFinite(best.roundTrip)) throw new Error("could not calibrate the paint clock");

  return best;
}

export async function pollUntil(
  check: () => Promise<boolean>,
  timeout: number,
  every: number,
  signal?: AbortSignal,
): Promise<void> {
  const deadline = performance.now() + timeout;
  const timer = new AbortController();
  const stopped = signal === undefined ? timer.signal : AbortSignal.any([signal, timer.signal]);
  const expired = () => new Error(`gave up waiting after ${timeout} ms`);

  const limit = sleep(timeout, undefined, { signal: stopped }).then(() => {
    throw expired();
  });

  void limit.catch(() => undefined);

  try {
    for (;;) {
      stopped.throwIfAborted();

      if (performance.now() >= deadline) throw expired();
      const ready = await Promise.race([check(), limit]);
      const remaining = deadline - performance.now();

      if (remaining <= 0) throw expired();

      if (ready) return;
      await sleep(Math.min(every, remaining), undefined, { signal: stopped });
    }
  } finally {
    timer.abort();
    await limit.catch(() => undefined);
  }
}
