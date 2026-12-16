// Plays scenarios against fresh Kvist profiles and collects their metrics.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { root, sleep } from "../drive/session.ts";
import { Kvist } from "./kvist.ts";
import {
  type Environment,
  environment,
  type Metrics,
  type Results,
  summarizeRuns,
} from "./results.ts";
import type { RunContext, Scenario } from "./scenarios/index.ts";
import { engineOf, seedEngine } from "./seed.ts";
import { serveSite, type Site } from "./server.ts";

export const PERF_DIR = join(root, ".perf");

const ENGINE_CACHE = join(PERF_DIR, "cache", "adblocker-engine.bin");

export interface RunOptions {
  readonly scenarios: ReadonlyArray<Scenario>;
  readonly repeat: number;
  readonly adblock: boolean;
  readonly trace: boolean;
  readonly quick: boolean;
  readonly signal: AbortSignal;
}

const say = (line: string) => process.stderr.write(`perf: ${line}\n`);

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

class CleanupFailed extends Error {}

interface Engine {
  readonly bytes: Buffer;
  readonly hash: string;
}

const pinEngine = (bytes: Buffer): Engine => ({
  bytes,
  hash: createHash("sha256").update(bytes).digest("hex"),
});

function publishEngine(bytes: Buffer): void {
  const parent = dirname(ENGINE_CACHE);

  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, ".fill-"));
  const file = join(dir, "engine");

  try {
    writeFileSync(file, bytes);
    renameSync(file, ENGINE_CACHE);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Pins the bytes for this run; one unmeasured launch fetches them if the cache is missing. */
async function loadEngine(site: Site, signal: AbortSignal): Promise<Engine> {
  if (existsSync(ENGINE_CACHE)) return pinEngine(readFileSync(ENGINE_CACHE));
  say("fetching ad-block filter lists once, into .perf/cache");
  const kvist = await Kvist.launch(site, { config: "", signal });

  try {
    await kvist.settle(60_000);
    const engine = engineOf(kvist.dir);

    for (let waited = 0; !existsSync(engine) && waited < 30_000; waited += 250) {
      await sleep(250, undefined, { signal });
    }

    if (!existsSync(engine)) {
      throw new Error("could not fetch the filter lists; run with --no-adblock, or try online");
    }

    const pinned = pinEngine(readFileSync(engine));
    const { enabled, engineHash } = await kvist.adblockStatus();

    if (!enabled || engineHash !== pinned.hash) {
      throw new Error(
        "Kvist did not attach the fetched ad-block engine; try again or use --no-adblock",
      );
    }

    publishEngine(pinned.bytes);

    return pinned;
  } finally {
    await kvist.stop();
  }
}

/** The launch a scenario uses, and the Kvist it last made, so the runner can stop it. */
interface ScenarioLaunch {
  readonly context: RunContext;
  readonly launched: () => Kvist | undefined;
}

interface TraceOutput {
  readonly path: string | undefined;
  readonly failed: (message: string) => void;
  readonly saved: (path: string) => void;
}

function context(
  site: Site,
  engine: Engine | null,
  signal: AbortSignal,
  trace: TraceOutput,
): ScenarioLaunch {
  let current: Kvist | undefined;
  const base = engine === null ? "adblock = false\n" : "";

  return {
    launched: () => current,
    context: {
      launch: async (request = {}) => {
        current = await Kvist.launch(site, {
          config: `${base}${request.config ?? ""}`,
          expectedEngineHash: engine?.hash ?? null,
          seed: (dir) => {
            if (engine !== null) seedEngine(engine.bytes, dir);
            request.seed?.(dir);
          },
          trace: trace.path,
          traceFailed: trace.failed,
          traceSaved: trace.saved,
          signal,
        });

        return current;
      },
    },
  };
}

let versions: Readonly<Record<string, string>> = {};

async function runOnce(
  site: Site,
  scenario: Scenario,
  engine: Engine | null,
  signal: AbortSignal,
  trace: TraceOutput,
): Promise<Metrics> {
  const { context: ctx, launched } = context(site, engine, signal, trace);
  let scenarioError: string | undefined;

  try {
    const metrics = await scenario.run(ctx);
    const kvist = launched();

    if (kvist !== undefined && Object.keys(versions).length === 0) {
      versions = (await kvist.perf()).main.versions;
    }

    return metrics;
  } catch (error) {
    scenarioError = errorMessage(error);
    throw error;
  } finally {
    await launched()
      ?.stop()
      .catch((error: Error) => {
        const cleanup = `could not stop Kvist: ${error.message}`;

        throw new CleanupFailed(
          scenarioError === undefined ? cleanup : `${scenarioError}; ${cleanup}`,
          {
            cause: error,
          },
        );
      });
  }
}

/**
 * Whether the Mac's screen is locked. A locked screen stops Chromium from
 * compositing, which skews paint times and GPU memory. Elsewhere always false.
 */
export function screenLocked(): boolean {
  if (process.platform !== "darwin") return false;
  const out = spawnSync("ioreg", ["-n", "Root", "-d1"], { encoding: "utf8" }).stdout ?? "";

  return /"CGSSessionScreenIsLocked"=Yes/.test(out);
}

async function waitForUnlock(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();

  if (!screenLocked()) return;
  say("the screen is locked; waiting for it to unlock");

  while (screenLocked()) await sleep(LOCK_POLL, undefined, { signal });
}

/** Most times one run is played again because the screen locked during it. */
const LOCK_RETRIES = 3;

const LOCK_POLL = 5_000;

/** Discards a run if a screen lock was observed. Polling can miss brief locks. */
async function lockFree(
  run: (attempt: number) => Promise<Metrics>,
  signal: AbortSignal,
): Promise<Metrics> {
  for (let attempt = 0; ; attempt++) {
    await waitForUnlock(signal);
    let locked = false;

    const watch = setInterval(() => {
      locked ||= screenLocked();
    }, LOCK_POLL);

    const sawLock = () => locked || screenLocked();

    try {
      const metrics = await run(attempt + 1);

      if (!sawLock()) return metrics;
    } catch (error) {
      if (error instanceof CleanupFailed || signal.aborted || !sawLock()) throw error;
    } finally {
      clearInterval(watch);
    }

    if (attempt >= LOCK_RETRIES) throw new Error("the screen locked during every attempt");
    say("the screen locked during the run; playing it again");
  }
}

/** One launch that is not measured, so the first measured run does not pay for a cold disk cache. */
async function warmUp(site: Site, signal: AbortSignal): Promise<void> {
  say("warming up");
  const kvist = await Kvist.launch(site, { config: "adblock = false\n", signal });

  try {
    await kvist.settle();
  } finally {
    await kvist.stop();
  }
}

function makeTraceDir(): string {
  const traces = join(PERF_DIR, "traces");

  mkdirSync(traces, { recursive: true });

  return mkdtempSync(join(traces, "run-"));
}

export async function run(options: RunOptions): Promise<Results> {
  const site = await serveSite();
  const startedAt = new Date();

  try {
    const { signal } = options;

    await waitForUnlock(signal);
    const engine = options.adblock ? await loadEngine(site, signal) : null;

    await warmUp(site, signal);
    const traceDir = options.trace ? makeTraceDir() : undefined;
    const scenarios: Record<string, Results["scenarios"][string]> = {};

    for (const scenario of options.scenarios) {
      const runs: Metrics[] = [];
      const errors: string[] = [];
      const traceErrors: string[] = [];
      const traceFiles: string[] = [];

      for (let i = 0; i < options.repeat; i++) {
        say(`${scenario.name} ${i + 1}/${options.repeat}: ${scenario.summary}`);
        const started = performance.now();

        const attemptFiles: string[] = [];
        const attemptErrors: string[] = [];

        try {
          const metrics = await lockFree((attempt) => {
            attemptFiles.length = 0;
            attemptErrors.length = 0;

            const path =
              traceDir !== undefined && i === 0
                ? join(traceDir, `${scenario.name}-attempt-${attempt}.pftrace`)
                : undefined;

            return runOnce(site, scenario, engine, signal, {
              path,
              saved: (file) => attemptFiles.push(relative(root, file)),
              failed: (message) => {
                say(`trace not saved: ${message}`);
                attemptErrors.push(message);
              },
            });
          }, signal);

          runs.push(metrics);
          traceFiles.push(...attemptFiles);
          say(
            `${scenario.name} ${i + 1}/${options.repeat}: ${((performance.now() - started) / 1000).toFixed(1)} s`,
          );
        } catch (error) {
          signal.throwIfAborted();
          const message = errorMessage(error);

          errors.push(message);
          say(`${scenario.name} ${i + 1}/${options.repeat} failed: ${message}`);
        } finally {
          traceErrors.push(...attemptErrors);
        }
      }

      const result = { runs, summary: summarizeRuns(runs), errors, traceErrors, traceFiles };

      scenarios[scenario.name] = result;
    }

    signal.throwIfAborted();
    const env: Environment = environment(root, versions);

    return {
      version: 1,
      createdAt: startedAt.toISOString(),
      environment: env,
      options: {
        scenarios: options.scenarios.map((scenario) => scenario.name),
        repeat: options.repeat,
        adblock: options.adblock,
        quick: options.quick,
      },
      engine: engine?.hash ?? null,
      scenarios,
    };
  } finally {
    await site.close();
  }
}
