// Collects every number the budgets name, then hands them to `evaluate`.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { root } from "../drive/session.ts";
import { type Budget, BUDGET_PATH, BUDGETS, type BundleBudget, decodeBudgets } from "./budgets.ts";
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
  /** A Git ref whose budget catalog is the comparison baseline. */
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

export function scenariosFor(
  budgets: ReadonlyArray<Budget>,
  timing: boolean,
  registry: ReadonlyArray<Scenario> = SCENARIOS,
): ReadonlyArray<Scenario> {
  const required = new Set<string>();

  for (const budget of budgets) {
    if (!("scenario" in budget)) continue;

    if (timing || (budget.kind !== "machine" && budget.timingOnly !== true)) {
      required.add(budget.scenario);
    }
  }

  const selected = registry.filter((scenario) => required.delete(scenario.name));

  if (required.size > 0) {
    throw new CheckError(`budget scenarios are not registered: ${[...required].join(", ")}`);
  }

  return selected;
}

/** The budgets as they stood on `ref`. Empty when the ref has no data catalog yet. */
export function budgetsAt(ref: string, cwd = root): ReadonlyArray<Budget> {
  const git = (...args: ReadonlyArray<string>) => spawnSync("git", args, { cwd, encoding: "utf8" });
  const verified = git("rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`);

  if (verified.status !== 0) throw new CheckError(`--base ${ref} is not a commit; fetch it first`);
  const commit = verified.stdout.trim();
  const listed = git("ls-tree", commit, "--", BUDGET_PATH);

  if (listed.status !== 0)
    throw new CheckError(`could not inspect --base ${ref}: ${listed.stderr}`);

  if (listed.stdout === "") return [];
  const shown = git("show", `${commit}:${BUDGET_PATH}`);

  if (shown.status !== 0) throw new CheckError(`could not read --base ${ref}: ${shown.stderr}`);

  try {
    return decodeBudgets(JSON.parse(shown.stdout));
  } catch (error) {
    throw new CheckError(`invalid ${BUDGET_PATH} at --base ${ref}: ${String(error)}`);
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
  const required = new Set<string>();

  if (options.resultsFile !== undefined) {
    results = readResultsFile(options.resultsFile);
  } else if (!options.staticOnly) {
    const scenarios = scenariosFor(budgets, options.timing);

    for (const scenario of scenarios) required.add(scenario.name);
    results = await run({
      scenarios,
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

      default: {
        if (results === undefined) return { state: "not run" };
        const reading = readingFromResults(results, budget.scenario, budget.metric);

        return reading.state === "not run" && required.has(budget.scenario)
          ? { state: "missing" }
          : reading;
      }
    }
  };

  const base = options.base === undefined ? undefined : budgetsAt(options.base);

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
