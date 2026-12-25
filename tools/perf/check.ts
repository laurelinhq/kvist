// Judges measured numbers against the budget catalog.
import { type Budget, MACHINES, type MachineName } from "./budgets.ts";
import { formatValue, type Results } from "./results.ts";

export type Status = "ok" | "FAIL" | "waived" | "STALE" | "report" | "not run";

/** What was measured for one budget. A scenario that did not run has no reading. */
export type Reading =
  | {
      readonly state: "measured";
      readonly median: number;
      readonly min: number;
      readonly max: number;
    }
  | { readonly state: "not run" }
  | { readonly state: "missing" };

export interface Verdict {
  readonly id: string;
  readonly kind: Budget["kind"];
  readonly status: Status;
  /** The median, or null when nothing was measured. */
  readonly value: number | null;
  readonly limit: number;
  /** A metric name, which says how to print the numbers. */
  readonly unit: string;
  readonly issue: string | null;
  readonly headroom: number | null;
  readonly detail: string;
}

export interface Context {
  readonly platform: string;
  readonly machine?: MachineName | undefined;
  /** Machine budgets gate only in a timing run, which repeats each scenario. */
  readonly timing?: boolean;
}

export const DEFAULT_TOLERANCE = 0.02;

/** A bundle or byte budget is worth lowering when it sits this far under its limit. */
const SLACK = 0.1;

const MIN_SLACK_BYTES = 4096;

export function budgetId(budget: Budget): string {
  switch (budget.kind) {
    case "bundle":
      return `bundle/${budget.name}`;
    case "query":
      return `query/${budget.statement}`;
    default:
      return `${budget.scenario}/${budget.metric}`;
  }
}

function unitOf(budget: Budget): string {
  switch (budget.kind) {
    case "bundle":
      return "bundle.bytes";
    case "query":
      return "query.count";
    default:
      return budget.metric;
  }
}

function platformLimit(budget: Budget, platform: string): number | undefined {
  return Object.entries(budget.platforms ?? {}).find(([name]) => name === platform)?.[1];
}

/** The goal for this platform, and what a waiver lets it reach. */
export function limitsOf(budget: Budget, platform: string): { limit: number; ceiling?: number } {
  const own = platformLimit(budget, platform);
  const base = own ?? budget.max;

  const limit =
    budget.kind === "bytes" ? base * (1 + (budget.tolerance ?? DEFAULT_TOLERANCE)) : base;

  return budget.waiver === undefined ? { limit } : { limit, ceiling: budget.waiver.ceiling };
}

export function matchMachine(environment: {
  readonly platform: string;
  readonly cpu: string;
  readonly memory: number;
}): MachineName | undefined {
  const gigabytes = Math.round(environment.memory / 2 ** 30);

  // SAFETY: the keys of MACHINES are exactly the names MachineName lists.
  const names = Object.keys(MACHINES) as ReadonlyArray<MachineName>;

  return names.find((name) => {
    const profile = MACHINES[name];

    return (
      profile.platform === environment.platform &&
      profile.cpu.test(environment.cpu) &&
      profile.memoryGb === gigabytes
    );
  });
}

export function measured(median: number, min = median, max = median): Reading {
  return { state: "measured", median, min, max };
}

export function readingFromResults(results: Results, scenario: string, metric: string): Reading {
  const result = results.scenarios[scenario];

  if (result === undefined) return { state: "not run" };
  const summary = result.summary[metric];

  return summary === undefined
    ? { state: "missing" }
    : measured(summary.median, summary.min, summary.max);
}

const quantity = (unit: string, value: number): string => formatValue(unit, value);

function lowerHint(budget: Budget, median: number, limit: number): string | undefined {
  if (budget.waiver !== undefined) return undefined;

  if (budget.kind === "count") {
    return median < limit ? `could lower to ${median}` : undefined;
  }

  if (
    (budget.kind === "bundle" || budget.kind === "bytes") &&
    median < limit * (1 - SLACK) &&
    limit - median >= MIN_SLACK_BYTES
  ) {
    return `could lower to ${quantity(unitOf(budget), Math.ceil(median))}`;
  }

  return undefined;
}

/** Judges one budget. A run set is over only when every run is over, so noise cannot fail it. */
export function judge(budget: Budget, context: Context, reading: Reading): Verdict {
  const id = budgetId(budget);
  const unit = unitOf(budget);
  const { limit, ceiling } = limitsOf(budget, context.platform);
  const onMachine = budget.kind === "machine" && context.machine === budget.machine;
  const gated = budget.kind !== "machine" || (onMachine && context.timing === true);
  const issue = budget.waiver?.issue ?? null;

  const verdict = (
    status: Status,
    detail: string,
    value: number | null = null,
    headroom: number | null = null,
  ): Verdict => ({ id, kind: budget.kind, status, value, limit, unit, issue, headroom, detail });

  if (reading.state === "not run") return verdict("not run", `${id}: the scenario did not run`);

  if (reading.state === "missing") {
    return verdict(
      gated ? "FAIL" : "report",
      `${id}: no measurement. The metric is missing from the results; was it renamed?`,
    );
  }

  const { median, min, max } = reading;
  const headroom = limit === 0 ? null : (limit - median) / limit;
  const numbers = `${quantity(unit, median)} against a limit of ${quantity(unit, limit)}`;

  if (!gated) {
    const why = onMachine ? "Gated only with --timing" : "Not gated on this machine";

    return verdict("report", `${id}: ${numbers}. ${why}.`, median, headroom);
  }

  if (budget.waiver !== undefined && ceiling !== undefined) {
    if (min > ceiling) {
      return verdict(
        "FAIL",
        `${id}: ${quantity(unit, median)} is over the waiver ceiling of ${quantity(unit, ceiling)} (${budget.waiver.issue}). The goal is ${quantity(unit, limit)}.`,
        median,
      );
    }

    if (max <= limit) {
      return verdict(
        "STALE",
        `${id}: ${numbers}. The waiver for ${budget.waiver.issue} is no longer needed; remove it from budgets.json.`,
        median,
      );
    }

    return verdict(
      "waived",
      `${id}: ${numbers}. Known over the goal, waived for ${budget.waiver.issue}; ceiling ${quantity(unit, ceiling)}.`,
      median,
    );
  }

  if (min > limit) return verdict("FAIL", `${id}: ${numbers}.`, median);

  const hint = lowerHint(budget, median, limit);

  return verdict(
    "ok",
    hint === undefined ? `${id}: ${numbers}.` : `${id}: ${numbers}; ${hint}.`,
    median,
    headroom,
  );
}

export function evaluate(
  budgets: ReadonlyArray<Budget>,
  context: Context,
  read: (budget: Budget) => Reading,
): ReadonlyArray<Verdict> {
  return budgets.map((budget) => judge(budget, context, read(budget)));
}

export const failed = (verdicts: ReadonlyArray<Verdict>): ReadonlyArray<Verdict> =>
  verdicts.filter((verdict) => verdict.status === "FAIL" || verdict.status === "STALE");

const statusText = (verdict: Verdict): string =>
  verdict.status === "waived" && verdict.issue !== null
    ? `waived ${verdict.issue}`
    : verdict.status;

const share = (value: number): string => `${(value * 100).toFixed(0)} %`;

export function verdictTable(verdicts: ReadonlyArray<Verdict>): string {
  const idle = verdicts.filter((verdict) => verdict.status === "not run");
  const played = verdicts.filter((verdict) => verdict.status !== "not run");

  const lines = [
    "| budget | value | limit | status | headroom |",
    "| --- | ---: | ---: | --- | ---: |",
    ...played.map(
      (verdict) =>
        `| ${verdict.id} | ${verdict.value === null ? "" : quantity(verdict.unit, verdict.value)} | ${quantity(verdict.unit, verdict.limit)} | ${statusText(verdict)} | ${verdict.headroom === null ? "" : share(verdict.headroom)} |`,
    ),
  ];

  if (idle.length > 0) {
    lines.push("", `${idle.length} budget(s) not run: their scenarios did not play in this mode.`);
  }

  const problems = failed(verdicts);

  if (problems.length > 0) {
    lines.push("", `${problems.length} budget(s) broken:`);

    for (const problem of problems) lines.push(`- ${problem.status}: ${problem.detail}`);
  }

  const hints = verdicts.filter(
    (verdict) => verdict.status === "ok" && verdict.detail.includes("; could lower"),
  );

  if (hints.length > 0) {
    lines.push("", "Room to lower:");

    for (const hint of hints) lines.push(`- ${hint.detail}`);
  }

  return `${lines.join("\n")}\n`;
}

export interface Raised {
  readonly id: string;
  readonly change: string;
  readonly why: string;
}

function bundleTarget(source: Extract<Budget, { kind: "bundle" }>["source"]): string {
  return "file" in source
    ? `file ${source.file}`
    : `entry ${source.entry}${source.lazy ? ` + ${source.lazy}` : ""}`;
}

function limitChanges(before: Budget, after: Budget): ReadonlyArray<string> {
  const unit = unitOf(after);
  const changes: string[] = [];

  if (before.kind === "bundle" && after.kind === "bundle") {
    const priorTarget = bundleTarget(before.source);
    const target = bundleTarget(after.source);

    if (priorTarget !== target) changes.push(`target ${priorTarget} → ${target}`);
  }

  if (
    (before.kind === "count" || before.kind === "bytes") &&
    (after.kind === "count" || after.kind === "bytes") &&
    before.timingOnly !== true &&
    after.timingOnly === true
  ) {
    changes.push("moved out of the default check");
  }

  if (after.max > before.max) {
    changes.push(`max ${quantity(unit, before.max)} → ${quantity(unit, after.max)}`);
  }

  if (
    after.kind === "bytes" &&
    before.kind === "bytes" &&
    (after.tolerance ?? DEFAULT_TOLERANCE) > (before.tolerance ?? DEFAULT_TOLERANCE)
  ) {
    changes.push(
      `tolerance ${share(before.tolerance ?? DEFAULT_TOLERANCE)} → ${share(after.tolerance ?? DEFAULT_TOLERANCE)}`,
    );
  }

  const platforms = new Set([
    ...Object.keys(before.platforms ?? {}),
    ...Object.keys(after.platforms ?? {}),
  ]);

  for (const platform of platforms) {
    const was = platformLimit(before, platform) ?? before.max;
    const value = platformLimit(after, platform) ?? after.max;

    if (value > was) changes.push(`${platform} ${quantity(unit, was)} → ${quantity(unit, value)}`);
  }

  if (after.waiver !== undefined) {
    if (before.waiver === undefined) {
      changes.push(`waiver added for ${after.waiver.issue}`);
    } else if (after.waiver.ceiling > before.waiver.ceiling) {
      changes.push(
        `waiver ceiling ${quantity(unit, before.waiver.ceiling)} → ${quantity(unit, after.waiver.ceiling)}`,
      );
    }
  }

  return changes;
}

/** Budgets that this branch made easier to meet, with the reason each one gives. */
export function raisedBudgets(
  base: ReadonlyArray<Budget>,
  current: ReadonlyArray<Budget>,
): ReadonlyArray<Raised> {
  const after = new Map(current.map((budget) => [budgetId(budget), budget] as const));

  return base.flatMap((before) => {
    const id = budgetId(before);
    const budget = after.get(id);

    if (budget === undefined) return [{ id, change: "budget removed", why: before.why }];

    if (budget.kind !== before.kind) {
      return [{ id, change: `kind ${before.kind} → ${budget.kind}`, why: budget.why }];
    }

    const changes = limitChanges(before, budget);

    return changes.length === 0 ? [] : [{ id, change: changes.join(", "), why: budget.why }];
  });
}

export interface Report {
  readonly commit: string;
  readonly createdAt: string;
  readonly platform: string;
  readonly machine: string | null;
  readonly verdicts: ReadonlyArray<Verdict>;
  readonly raised: ReadonlyArray<Raised>;
  readonly runErrors: ReadonlyArray<string>;
}

const marks: Readonly<Record<Status, string>> = {
  ok: "ok",
  FAIL: "**FAIL**",
  waived: "waived",
  STALE: "**STALE**",
  report: "report",
  "not run": "not run",
};

function changeText(before: Verdict | undefined, after: Verdict): string {
  if (before?.value == null || after.value === null) return "";

  if (before.value === after.value) return "0";
  const delta = after.value - before.value;

  if (before.value === 0) return `${delta > 0 ? "+" : ""}${quantity(after.unit, delta)}`;

  return `${delta > 0 ? "+" : ""}${((delta / Math.abs(before.value)) * 100).toFixed(1)} %`;
}

/** The PR comment: each budget with the main branch's number beside this branch's. */
export function commentTable(pr: Report, main: Report | undefined): string {
  const earlier = new Map((main?.verdicts ?? []).map((verdict) => [verdict.id, verdict] as const));
  const broken = failed(pr.verdicts);

  const clean = (verdict: Verdict): boolean =>
    verdict.kind === "query" && verdict.status === "ok" && verdict.value === 0;

  const played = pr.verdicts.filter(
    (verdict) => verdict.status !== "not run" && verdict.status !== "report" && !clean(verdict),
  );

  const scanFree = pr.verdicts.filter(clean).length;

  const reported = pr.verdicts.filter((verdict) => verdict.status === "report").length;
  const skipped = pr.verdicts.filter((verdict) => verdict.status === "not run").length;
  const waived = pr.verdicts.filter((verdict) => verdict.status === "waived").length;

  const lines = [
    "<!-- kvist-perf-check -->",
    "### Performance budgets",
    "",
    `Measured commit: \`${pr.commit}\`.`,
    "",
    pr.runErrors.length > 0
      ? `The check did not finish cleanly (${pr.runErrors.length} error(s)). See the CI log.`
      : broken.length > 0
        ? `${broken.length} budget(s) are broken. See the rows in bold.`
        : "All budgets checked in this run passed or had an active waiver.",
    "",
    "| budget | main | this PR | change | limit | status |",
    "| --- | ---: | ---: | ---: | ---: | --- |",
    ...played.map((verdict) => {
      const before = earlier.get(verdict.id);

      return `| ${verdict.id} | ${before?.value == null ? "" : quantity(verdict.unit, before.value)} | ${verdict.value === null ? "" : quantity(verdict.unit, verdict.value)} | ${changeText(before, verdict)} | ${quantity(verdict.unit, verdict.limit)} | ${verdict.status === "waived" ? statusText(verdict) : marks[verdict.status]} |`;
    }),
  ];

  if (pr.raised.length > 0) {
    lines.push("", "#### Budgets raised or removed in this PR", "");

    for (const item of pr.raised) {
      const reason = item.change === "budget removed" ? "Previous reason" : "Why";

      lines.push(`- \`${item.id}\`: ${item.change}. ${reason}: ${item.why}`);
    }
  }

  if (scanFree > 0) lines.push("", `${scanFree} repository statement(s) scan no whole table.`);

  if (waived > 0) lines.push("", `${waived} budget(s) have an active waiver.`);

  if (skipped > 0) lines.push("", `${skipped} budget(s) were not run.`);

  if (reported > 0) {
    lines.push(
      "",
      `${reported} timing and memory budget(s) are not gated here. Run \`pnpm perf check --timing\` on the machine each one names.`,
    );
  }

  if (main === undefined) {
    lines.push("", "_No saved run on main to compare with._");
  } else {
    lines.push("", `Main comparison: \`${main.commit}\`.`);
  }

  return `${lines.join("\n")}\n`;
}
