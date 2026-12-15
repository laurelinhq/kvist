// Plays scenarios against fresh Kvist profiles and collects their metrics.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
import { copyEngine, engineOf } from "./seed.ts";
import { serveSite, type Site } from "./server.ts";

export const PERF_DIR = join(root, ".perf");

const ENGINE_CACHE = join(PERF_DIR, "cache", "adblocker-engine.bin");

export interface RunOptions {
  readonly scenarios: ReadonlyArray<Scenario>;
  readonly repeat: number;
  readonly adblock: boolean;
  readonly trace: boolean;
  readonly quick: boolean;
}

const say = (line: string) => process.stderr.write(`perf: ${line}\n`);

const sha256 = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

/** The cached ad-block engine; one launch with blocking on fetches it the first time. */
async function ensureEngine(site: Site): Promise<string> {
  if (existsSync(ENGINE_CACHE)) return ENGINE_CACHE;
  say("fetching ad-block filter lists once, into .perf/cache");
  const kvist = await Kvist.launch(site, { config: "" });

  try {
    await kvist.settle(60_000);
    const engine = engineOf(kvist.dir);

    for (let waited = 0; !existsSync(engine) && waited < 30_000; waited += 250) await sleep(250);

    if (!existsSync(engine)) {
      throw new Error("could not fetch the filter lists; run with --no-adblock, or try online");
    }

    mkdirSync(dirname(ENGINE_CACHE), { recursive: true });
    copyFileSync(engine, ENGINE_CACHE);

    return ENGINE_CACHE;
  } finally {
    await kvist.stop();
  }
}

/** The launch a scenario uses, and the Kvist it last made, so the runner can stop it. */
interface ScenarioLaunch {
  readonly context: RunContext;
  readonly launched: () => Kvist | undefined;
}

function context(site: Site, options: RunOptions, trace: string | undefined): ScenarioLaunch {
  let current: Kvist | undefined;
  const base = options.adblock ? "" : "adblock = false\n";

  return {
    launched: () => current,
    context: {
      launch: async (request = {}) => {
        current = await Kvist.launch(site, {
          config: `${base}${request.config ?? ""}`,
          seed: (dir) => {
            if (options.adblock) copyEngine(ENGINE_CACHE, dir);
            request.seed?.(dir);
          },
          trace,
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
  options: RunOptions,
  trace: string | undefined,
): Promise<Metrics> {
  const { context: ctx, launched } = context(site, options, trace);

  try {
    const metrics = await scenario.run(ctx);
    const kvist = launched();

    if (kvist !== undefined && Object.keys(versions).length === 0) {
      versions = (await kvist.perf()).main.versions;
    }

    return metrics;
  } finally {
    await launched()
      ?.stop()
      .catch((error: Error) => say(`could not stop Kvist: ${error.message}`));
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

async function waitForUnlock(): Promise<void> {
  if (!screenLocked()) return;
  say("the screen is locked; waiting for it to unlock");

  while (screenLocked()) await sleep(5_000);
}

/** Most times one run is played again because the screen locked during it. */
const LOCK_RETRIES = 3;

const LOCK_POLL = 5_000;

/** Plays `run` with the screen unlocked from start to end, again if it locked meanwhile. */
async function lockFree(run: () => Promise<Metrics>): Promise<Metrics> {
  for (let attempt = 0; ; attempt++) {
    await waitForUnlock();
    let locked = false;

    // Polled, so a lock and unlock in the middle of a run is seen too.
    const watch = setInterval(() => {
      locked ||= screenLocked();
    }, LOCK_POLL);

    const metrics = await run().finally(() => clearInterval(watch));

    if (!locked && !screenLocked()) return metrics;

    if (attempt >= LOCK_RETRIES) throw new Error("the screen locked during every attempt");
    say("the screen locked during the run; playing it again");
  }
}

/** One launch that is not measured, so the first measured run does not pay for a cold disk cache. */
async function warmUp(site: Site): Promise<void> {
  say("warming up");
  const kvist = await Kvist.launch(site, { config: "adblock = false\n" });

  try {
    await kvist.settle();
  } finally {
    await kvist.stop();
  }
}

export async function run(options: RunOptions): Promise<Results> {
  const site = await serveSite();
  const startedAt = new Date();

  try {
    const engine = options.adblock ? await ensureEngine(site) : null;

    await warmUp(site);
    const scenarios: Record<string, Results["scenarios"][string]> = {};

    for (const scenario of options.scenarios) {
      const runs: Metrics[] = [];
      const errors: string[] = [];

      for (let i = 0; i < options.repeat; i++) {
        say(`${scenario.name} ${i + 1}/${options.repeat}: ${scenario.summary}`);
        const started = performance.now();

        const trace =
          options.trace && i === 0
            ? join(PERF_DIR, "traces", `${scenario.name}.pftrace`)
            : undefined;

        if (trace !== undefined) mkdirSync(dirname(trace), { recursive: true });

        try {
          runs.push(await lockFree(() => runOnce(site, scenario, options, trace)));
          say(
            `${scenario.name} ${i + 1}/${options.repeat}: ${((performance.now() - started) / 1000).toFixed(1)} s`,
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);

          errors.push(message);
          say(`${scenario.name} ${i + 1}/${options.repeat} failed: ${message}`);
        }
      }

      scenarios[scenario.name] =
        errors.length > 0
          ? { runs, summary: summarizeRuns(runs), errors }
          : { runs, summary: summarizeRuns(runs) };
    }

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
      engine: engine === null ? null : sha256(engine),
      scenarios,
    };
  } finally {
    await site.close();
  }
}
