// Collects every number the budgets name, then hands them to `evaluate`.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "../drive/session.ts";
import { type Budget, BUDGETS, type BundleBudget } from "./budgets.ts";
import { bundleSizes } from "./bundles.ts";
import {
  evaluate,
  matchMachine,
  measured,
  type Reading,
  type Report,
  raisedBudgets,
  readingFromResults,
} from "./check.ts";
import { type Environment, environment, type Results } from "./results.ts";
import { run } from "./runner.ts";
import { SCENARIOS, type Scenario } from "./scenarios/index.ts";

export interface CheckOptions {
  /** Bundles and query plans only; Electron does not start. */
  readonly staticOnly: boolean;
  /** Add the scenarios that only feed timing and leak budgets, and repeat each. */
  readonly timing: boolean;
  /** Check this results file instead of running scenarios. */
  readonly resultsFile: string | undefined;
  readonly repeat: number;
  readonly adblock: boolean;
  /** A git ref whose budgets.ts is the baseline for the list of raised budgets. */
  readonly base: string | undefined;
  readonly signal: AbortSignal;
}

export interface Checked {
  readonly report: Report;
  /** The scenario results behind the report, when scenarios played. */
  readonly results: Results | undefined;
}

/** A problem with how `check` was asked to run, not a broken budget. */
export class CheckError extends Error {}

const QUERY_TEST = "src/main/db/query-plans.test.ts";

type Plans = Readonly<Record<string, { readonly scans: number }>>;

function queryPlans(): { readonly plans: Plans; readonly error?: string } {
  const dir = mkdtempSync(join(tmpdir(), "kvist-plans-"));
  const out = join(dir, "plans.json");

  try {
    const test = spawnSync(join(root, "node_modules/.bin/vp"), ["test", "run", QUERY_TEST], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, KVIST_QUERY_PLANS_OUT: out },
    });

    const diagnostics = [test.error?.message, test.stdout, test.stderr].filter(Boolean).join("\n");

    try {
      // SAFETY: the test writes this file from its own result type.
      const plans = JSON.parse(readFileSync(out, "utf8")) as Plans;

      return test.status === 0
        ? { plans }
        : { plans, error: `query plan tests failed:\n${diagnostics}` };
    } catch {
      throw new CheckError(`the query plan tests did not produce measurements:\n${diagnostics}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The scenarios a mode plays: the CI set, plus every scenario a budget names under `--timing`. */
export function scenariosFor(
  budgets: ReadonlyArray<Budget>,
  timing: boolean,
): ReadonlyArray<Scenario> {
  const named = new Set(
    budgets.flatMap((budget) => ("scenario" in budget ? [budget.scenario] : [])),
  );

  return SCENARIOS.filter((scenario) => scenario.check || (timing && named.has(scenario.name)));
}

/** The budgets as they stood on `ref`. Empty when the ref has no budgets file yet. */
async function budgetsAt(ref: string): Promise<ReadonlyArray<Budget>> {
  const verified = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
    cwd: root,
  });

  if (verified.status !== 0) throw new CheckError(`--base ${ref} is not a commit; fetch it first`);

  const shown = spawnSync("git", ["show", `${ref}:tools/perf/budgets.ts`], {
    cwd: root,
    encoding: "utf8",
  });

  if (shown.status !== 0) return [];

  const dir = mkdtempSync(join(tmpdir(), "kvist-budgets-"));
  const file = join(dir, "budgets.ts");

  try {
    writeFileSync(file, shown.stdout);
    // SAFETY: the base file is an earlier copy of ./budgets.ts.
    const loaded = (await import(pathToFileURL(file).href)) as typeof import("./budgets.ts");

    return loaded.BUDGETS;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const readResultsFile = (path: string): Results =>
  // SAFETY: only `pnpm perf run` and `pnpm perf check` write these files, from a `Results`.
  JSON.parse(readFileSync(resolve(path), "utf8")) as Results;

export async function check(options: CheckOptions): Promise<Checked> {
  const { plans, error: queryError } = queryPlans();
  const budgets = BUDGETS;

  const sizes = bundleSizes(
    root,
    budgets.filter((budget): budget is BundleBudget => budget.kind === "bundle"),
  );

  let results: Results | undefined;
  const runErrors: string[] = [];

  if (options.resultsFile !== undefined) {
    results = readResultsFile(options.resultsFile);
  } else if (!options.staticOnly) {
    results = await run({
      scenarios: scenariosFor(budgets, options.timing),
      repeat: options.repeat,
      adblock: options.adblock,
      trace: false,
      quick: false,
      signal: options.signal,
    });
  }

  if (queryError !== undefined) runErrors.push(queryError);

  for (const [name, scenario] of Object.entries(results?.scenarios ?? {})) {
    for (const error of scenario.errors ?? []) runErrors.push(`${name}: ${error}`);
  }

  const env: Environment = results?.environment ?? environment(root, {});
  const machine = matchMachine(env);

  const read = (budget: Budget): Reading => {
    switch (budget.kind) {
      case "bundle": {
        const size = sizes.get(budget.name);

        return size === undefined ? { state: "missing" } : measured(size);
      }

      case "query": {
        const plan = plans[budget.statement];

        return plan === undefined ? { state: "missing" } : measured(plan.scans);
      }

      default:
        return results === undefined
          ? { state: "not run" }
          : readingFromResults(results, budget.scenario, budget.metric);
    }
  };

  const base = options.base === undefined ? undefined : await budgetsAt(options.base);

  return {
    results: options.resultsFile === undefined ? results : undefined,
    report: {
      runErrors,
      commit: env.commit,
      createdAt: new Date().toISOString(),
      platform: env.platform,
      machine: machine ?? null,
      verdicts: evaluate(
        budgets,
        { platform: env.platform, machine, timing: options.timing },
        read,
      ),
      raised: base === undefined ? [] : raisedBudgets(base, budgets),
    },
  };
}
