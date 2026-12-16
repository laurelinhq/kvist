// The results file `pnpm perf run` writes, and the table `pnpm perf compare` prints.
import { spawnSync } from "node:child_process";
import { cpus, platform, release, totalmem } from "node:os";
import { median, spread } from "../../src/shared/perf/stats.ts";

/** One run's numbers, by flat name. Units follow the name: see `unitOf`. */
export type Metrics = Record<string, number>;

export interface MetricSummary {
  readonly median: number;
  readonly min: number;
  readonly max: number;
  /** (max − min) / median. */
  readonly spread: number;
  readonly runs: number;
}

export interface ScenarioResult {
  readonly runs: ReadonlyArray<Metrics>;
  readonly summary: Readonly<Record<string, MetricSummary>>;
  /** Why runs are missing, one entry per failed run. */
  readonly errors?: ReadonlyArray<string>;
  readonly traceErrors?: ReadonlyArray<string>;
  /** Traces of the first repetition's accepted attempt, relative to the checkout. */
  readonly traceFiles?: ReadonlyArray<string>;
}

export interface Environment {
  readonly commit: string;
  readonly dirty: boolean;
  readonly platform: string;
  readonly release: string;
  readonly cpu: string;
  readonly cores: number;
  readonly memory: number;
  readonly power: string;
  readonly node: string;
  /** Electron, Chromium and Node inside Kvist, as main reports them. */
  readonly versions: Readonly<Record<string, string>>;
}

export interface Results {
  readonly version: 1;
  readonly createdAt: string;
  readonly environment: Environment;
  readonly options: Readonly<Record<string, string | number | boolean | ReadonlyArray<string>>>;
  /** SHA-256 of the ad-block engine, or null with blocking off. */
  readonly engine: string | null;
  readonly scenarios: Readonly<Record<string, ScenarioResult>>;
}

export function summarizeRuns(
  runs: ReadonlyArray<Metrics>,
): Readonly<Record<string, MetricSummary>> {
  const names = [...new Set(runs.flatMap((run) => Object.keys(run)))].sort();

  return Object.fromEntries(
    names.map((name) => {
      const values = runs.flatMap((run) => (name in run ? [run[name]!] : []));

      const summary: MetricSummary = {
        median: median(values),
        min: Math.min(...values),
        max: Math.max(...values),
        spread: spread(values),
        runs: values.length,
      };

      return [name, summary] as const;
    }),
  );
}

const git = (root: string, args: ReadonlyArray<string>): string =>
  spawnSync("git", args, { cwd: root, encoding: "utf8" }).stdout?.trim() ?? "";

/** Whether the Mac runs on battery, which slows it down. Empty elsewhere. */
function powerSource(): string {
  if (platform() !== "darwin") return "";
  const out = spawnSync("pmset", ["-g", "batt"], { encoding: "utf8" }).stdout ?? "";

  return /'([^']+)'/.exec(out)?.[1] ?? "";
}

export function environment(root: string, versions: Readonly<Record<string, string>>): Environment {
  return {
    commit: git(root, ["rev-parse", "--short", "HEAD"]),
    dirty: git(root, ["status", "--porcelain"]) !== "",
    platform: platform(),
    release: release(),
    cpu: cpus()[0]?.model ?? "",
    cores: cpus().length,
    memory: totalmem(),
    power: powerSource(),
    node: process.version,
    versions,
  };
}

type Unit = "bytes" | "ms" | "count" | "fps";

/** `*.count` and `*.messages` are counts, `memory.*`, `heap.*` and `*.bytes` are bytes, `*.fps` is a rate, anything else is milliseconds. */
export function unitOf(metric: string): Unit {
  if (metric.endsWith(".count") || metric.endsWith(".messages")) return "count";

  if (metric.startsWith("memory.") || metric.startsWith("heap.") || metric.endsWith(".bytes"))
    return "bytes";

  return metric.endsWith(".fps") ? "fps" : "ms";
}

export function formatValue(metric: string, value: number): string {
  switch (unitOf(metric)) {
    case "bytes":
      return Math.abs(value) >= 1024 * 1024
        ? `${(value / 1024 / 1024).toFixed(1)} MB`
        : `${(value / 1024).toFixed(1)} KB`;
    case "count":
      return String(Math.round(value));
    case "fps":
      return value.toFixed(0);
    case "ms":
      return Math.abs(value) >= 100 ? `${value.toFixed(0)} ms` : `${value.toFixed(2)} ms`;
  }
}

/**
 * The metrics `compare` may flag. The rest are trends: shown, never flagged.
 * Maxima, sub-millisecond timers and event-loop delay swing with the machine's
 * load. See internal/performance.md.
 */
const HEADLINE: ReadonlyArray<RegExp> = [
  /^memory\.(total|main|chrome|gpu|network|tab|tab\.mean)$/,
  /^heap\.(main|chrome)\.used$/,
  /^startup\.(chrome-first-frame|first-tab-loaded)$/,
  /^keys\.screen\.p50$/,
  /^keys\.update\.p99$/,
  /^(completion\.omnibox|history\.search)\.p50$/,
  /^(restore\.load|tabs\.open|heavy\.load)$/,
  /^adblock\.beforeRequest\.total$/,
  /^ipc\.chrome\.snapshot\.bytes$/,
  /^(webContents|processes)\.delta\.count$/,
  /^hidden\.(visible|raf)\.count$/,
];

export const isHeadline = (metric: string): boolean =>
  HEADLINE.some((pattern) => pattern.test(metric));

export interface Change {
  readonly scenario: string;
  readonly metric: string;
  readonly headline: boolean;
  readonly before: MetricSummary;
  readonly after: MetricSummary;
  /** (after − before) / before. From 0, any change is infinite. */
  readonly change: number;
  readonly flagged: boolean;
}

function relativeChange(before: number, after: number): number {
  if (before !== 0) return (after - before) / Math.abs(before);

  return after === 0 ? 0 : Math.sign(after) * Infinity;
}

/**
 * Every metric both results have. A headline metric is flagged when the runs
 * of one side all lie beyond the runs of the other, and the medians differ by
 * more than `threshold` and more than either side's spread.
 */
export function changes(a: Results, b: Results, threshold = 0.05): ReadonlyArray<Change> {
  const out: Change[] = [];

  for (const [scenario, before] of Object.entries(a.scenarios)) {
    const after = b.scenarios[scenario];

    if (after === undefined) continue;

    for (const [metric, x] of Object.entries(before.summary)) {
      const y = after.summary[metric];

      if (y === undefined) continue;
      const change = relativeChange(x.median, y.median);
      const apart = y.min > x.max || y.max < x.min;
      const headline = isHeadline(metric);

      out.push({
        scenario,
        metric,
        headline,
        before: x,
        after: y,
        change,
        flagged: headline && apart && Math.abs(change) > Math.max(threshold, x.spread, y.spread),
      });
    }
  }

  return out;
}

const share = (value: number): string => `${(value * 100).toFixed(1)} %`;

const percent = (value: number): string =>
  Number.isFinite(value) ? `${value > 0 ? "+" : ""}${share(value)}` : value > 0 ? "+∞" : "−∞";

export function coverageNotes(scenario: ScenarioResult): string[] {
  const partial = scenario.runs.filter((run) =>
    Object.entries(run).some(
      ([name, count]) =>
        name.startsWith("loop.") && name.endsWith(".unavailable.count") && count > 0,
    ),
  ).length;

  const noPaint = scenario.runs.filter((run) => run["keys.screen.unavailable.count"] === 1).length;
  const notes: string[] = [];

  if (partial > 0) {
    notes.push(
      `Partial loop timings in ${partial} of ${scenario.runs.length} samples. Check loop.*.unavailable.count in the results file.`,
    );
  }

  if (noPaint > 0) {
    notes.push(
      `Paint probe unavailable in ${noPaint} of ${scenario.runs.length} samples. Those samples have no key-to-screen measurements.`,
    );
  }

  return notes;
}

function scenarioNotes(side: "A" | "B", scenario: ScenarioResult | undefined): string[] {
  if (scenario === undefined) return [`- ${side}: scenario not run.`];

  return [
    ...(scenario.errors ?? []).map((error) => `- ${side}: failed run: ${error}`),
    ...(scenario.traceErrors ?? []).map((error) => `- ${side}: trace not saved: ${error}`),
    ...coverageNotes(scenario).map((note) => `- ${side}: ${note}`),
  ];
}

/** A markdown table per scenario. `all` keeps metrics that were not flagged. */
export function compareTable(a: Results, b: Results, threshold = 0.05, all = true): string {
  const rows = changes(a, b, threshold);
  const headlines = rows.filter((row) => row.headline);

  const lines = [
    `A: ${a.environment.commit}${a.environment.dirty ? " (dirty)" : ""}, ${a.createdAt}`,
    `B: ${b.environment.commit}${b.environment.dirty ? " (dirty)" : ""}, ${b.createdAt}`,
    `Ad-block engine A: ${a.engine ?? "off"}`,
    `Ad-block engine B: ${b.engine ?? "off"}`,
    "",
    `${rows.filter((row) => row.flagged).length} of ${headlines.length} headline metrics flagged: ranges apart, and the change over ${share(threshold)} and over both spreads. Trend metrics are marked ~ and never flagged.`,
  ];

  if (a.engine !== b.engine) {
    lines.push("", "Ad-block engines differ. The two runs may have loaded different resources.");
  }

  for (const scenario of new Set([...Object.keys(a.scenarios), ...Object.keys(b.scenarios)])) {
    const shared = rows.filter((row) => row.scenario === scenario);
    const shown = all ? shared : shared.filter((row) => row.flagged);

    const notes = [
      ...scenarioNotes("A", a.scenarios[scenario]),
      ...scenarioNotes("B", b.scenarios[scenario]),
    ];

    if (shared.length === 0) notes.push("No comparable measurements.");

    if (shown.length === 0 && notes.length === 0) continue;
    lines.push("", `### ${scenario}`, "", ...notes);

    if (shown.length === 0) continue;
    lines.push(
      "",
      "| metric | A | B | change | spread A | spread B | |",
      "| --- | ---: | ---: | ---: | ---: | ---: | --- |",
    );

    for (const row of shown) {
      const mark = row.flagged ? "⚑" : row.headline ? "" : "~";

      lines.push(
        `| ${row.metric} | ${formatValue(row.metric, row.before.median)} | ${formatValue(row.metric, row.after.median)} | ${percent(row.change)} | ${share(row.before.spread)} | ${share(row.after.spread)} | ${mark} |`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}
