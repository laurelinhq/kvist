// One isolated Kvist in perf mode, with the calls scenarios make on it.
import { Request } from "../../src/main/agent/protocol.ts";
import type { Summary } from "../../src/shared/perf/stats.ts";
import { launch, type Session, sendTo, shutdown, sleep } from "../drive/session.ts";
import type { Site } from "./server.ts";

const R = Request.cases;

/** Electron switches for every perf launch: `gc()` everywhere, and exact JS heap sizes in renderers. */
const ELECTRON_ARGS = ["--js-flags=--expose-gc", "--enable-precise-memory-info"];

export interface ProcessInfo {
  readonly pid: number;
  readonly type: string;
  readonly kind: string;
  readonly roles: ReadonlyArray<string>;
}

export interface Traffic {
  readonly messages: number;
  readonly bytes: number;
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
    readonly keys: ReadonlyArray<number>;
    readonly ipc: Readonly<Record<string, Record<"in" | "out", Record<string, Traffic>>>>;
    readonly heap: { readonly heapUsed: number; readonly rss: number };
    readonly versions: Readonly<Record<string, string>>;
  };
  readonly loops: Readonly<Record<string, Readonly<Record<string, Summary>> | null>>;
  readonly frames: {
    readonly paints: {
      readonly firstFrame: number | null;
      readonly frames: ReadonlyArray<number>;
    } | null;
    /** How far the chrome's clock runs ahead of main's. */
    readonly clock: { readonly roundTrip: number; readonly offset: number };
  } | null;
}

export interface KvistOptions {
  readonly config: string;
  /** Writes into a new profile before Electron starts. */
  readonly seed?: (dir: string) => void;
  /** Where to save a Chromium trace of each launch; none when undefined. */
  readonly trace?: string;
}

export class Kvist {
  readonly site: Site;
  #session: Session;
  #trace: string | undefined;
  #launches = 1;

  private constructor(site: Site, session: Session, trace: string | undefined) {
    this.site = site;
    this.#session = session;
    this.#trace = trace;
  }

  static async launch(site: Site, options: KvistOptions): Promise<Kvist> {
    const session = await launch({
      config: options.config,
      args: ELECTRON_ARGS,
      env: { KVIST_PERF: "1" },
      seed: options.seed,
    });

    const kvist = new Kvist(site, session, options.trace);

    await kvist.#startTrace();

    return kvist;
  }

  get dir(): string {
    return this.#session.dir;
  }

  send(body: Request, timeout?: number): Promise<unknown> {
    return sendTo(this.#session, body, timeout);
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

  async gc(): Promise<void> {
    await this.send(R.Gc.make({}));
  }

  /** Polls `check` until it answers true, every `every` ms, for up to `timeout` ms. */
  async until(check: () => Promise<boolean>, timeout = 10_000, every = 50): Promise<void> {
    for (let waited = 0; !(await check()); waited += every) {
      if (waited > timeout) throw new Error(`gave up waiting after ${timeout} ms`);
      await sleep(every);
    }
  }

  /** Quits, then starts again in the same profile, after `seed` writes into it. */
  async relaunch(seed?: (dir: string) => void): Promise<void> {
    await this.#stopTrace();
    const dir = this.dir;

    await shutdown(true);
    seed?.(dir);
    this.#session = await launch({
      profile: dir,
      args: ELECTRON_ARGS,
      env: { KVIST_PERF: "1" },
    });
    this.#launches++;
    await this.#startTrace();
  }

  async stop(): Promise<void> {
    await this.#stopTrace().catch(() => undefined);
    await shutdown();
  }

  async #startTrace(): Promise<void> {
    if (this.#trace !== undefined) await this.send(R.Trace.make({ action: "start" }));
  }

  async #stopTrace(): Promise<void> {
    if (this.#trace === undefined) return;
    const path = this.#trace.replace(/\.pftrace$/, `-${this.#launches}.pftrace`);

    await this.send(R.Trace.make({ action: "stop", path }), 120_000);
  }
}
