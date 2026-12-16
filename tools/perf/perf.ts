// Measures Kvist's memory and responsiveness. Run `pnpm perf help` for the commands.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DriveError } from "../drive/session.ts";
import { compareTable, formatValue, loopCoverageNote, type Results } from "./results.ts";
import { PERF_DIR, run } from "./runner.ts";
import { SCENARIOS } from "./scenarios/index.ts";

const USAGE = `pnpm perf <command>

  run [options]                 play the scenarios and write a results file
    --scenario a,b              only these scenarios (see \`list\`)
    --repeat n                  runs per scenario, each in a fresh profile (default 3)
    --quick                     startup, idle, tabs-10 and keys, once each
    --no-adblock                run with ad blocking off
    --trace                     save a Chromium trace of each scenario's first run
    --out file                  where to write (default .perf/results/<time>-<commit>.json)
  compare <a.json> <b.json>     a table of medians, changes and noise
    --threshold n               smallest change to flag, as a share (default 0.05)
    --changed                   show only flagged metrics
  show <file>                   the medians in one results file
  list                          the scenarios`;

const DEFAULT_REPEAT = 3;

class UsageError extends Error {}

function usage(message: string): never {
  throw new UsageError(message);
}

interface Flags {
  readonly rest: ReadonlyArray<string>;
  readonly named: ReadonlyMap<string, string>;
}

const SWITCHES = new Set(["quick", "no-adblock", "trace", "changed"]);

function flags(args: ReadonlyArray<string>): Flags {
  const rest: string[] = [];
  const named = new Map<string, string>();

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;

    if (!arg.startsWith("--")) rest.push(arg);
    else if (SWITCHES.has(arg.slice(2))) named.set(arg.slice(2), "true");
    else named.set(arg.slice(2), args[++i] ?? usage(`${arg} needs a value`));
  }

  return { rest, named };
}

const readResults = (path: string): Results =>
  // SAFETY: only `pnpm perf run` writes these files, from a `Results`.
  JSON.parse(readFileSync(resolve(path), "utf8")) as Results;

function pickScenarios(named: ReadonlyMap<string, string>) {
  if (named.has("quick")) return SCENARIOS.filter((scenario) => scenario.quick);
  const asked = named.get("scenario");

  if (asked === undefined) return SCENARIOS;

  const seen = new Set<string>();

  return asked.split(",").map((name) => {
    if (seen.has(name)) usage(`scenario ${name} was selected more than once; use --repeat`);
    seen.add(name);

    return (
      SCENARIOS.find((scenario) => scenario.name === name) ?? usage(`no scenario called ${name}`)
    );
  });
}

async function runCommand(args: ReadonlyArray<string>): Promise<void> {
  const { named } = flags(args);
  const quick = named.has("quick");
  const repeat = Number(named.get("repeat") ?? (quick ? 1 : DEFAULT_REPEAT));

  if (!Number.isInteger(repeat) || repeat < 1) usage("--repeat needs a whole number above 0");

  const interruption = new AbortController();

  const interrupt = (): void => {
    if (interruption.signal.aborted) return;
    process.stderr.write("perf: interrupted; cleaning up this run\n");
    interruption.abort();
  };

  const scenarios = pickScenarios(named);

  process.on("SIGINT", interrupt);

  const results = await run({
    scenarios,
    repeat,
    adblock: !named.has("no-adblock"),
    trace: named.has("trace"),
    quick,
    signal: interruption.signal,
  })
    .catch((error: Error) => {
      if (!interruption.signal.aborted) throw error;
      process.exitCode = 130;

      return undefined;
    })
    .finally(() => process.off("SIGINT", interrupt));

  if (results === undefined) return;

  const stamp = results.createdAt.replace(/[:.]/g, "-");

  const out = resolve(
    named.get("out") ?? join(PERF_DIR, "results", `${stamp}-${results.environment.commit}.json`),
  );

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);
  process.stdout.write(`${out}\n`);

  const failed = Object.values(results.scenarios).filter((result) => result.errors?.length);

  const traceErrors = Object.values(results.scenarios).flatMap(
    (result) => result.traceErrors ?? [],
  );

  if (traceErrors.length > 0) {
    process.stderr.write(`perf: ${traceErrors.length} trace(s) could not be saved\n`);
    process.exitCode = 1;
  }

  if (failed.length > 0) {
    process.stderr.write(`perf: ${failed.length} scenario(s) had failed runs\n`);
    process.exitCode = 1;
  }
}

function show([path = usage("show needs a results file")]: ReadonlyArray<string>): void {
  const results = readResults(path);
  const lines = [`${results.environment.commit} ${results.createdAt}`];

  for (const [name, scenario] of Object.entries(results.scenarios)) {
    lines.push("", `### ${name}`, "", "| metric | median | spread |", "| --- | ---: | ---: |");

    for (const [metric, summary] of Object.entries(scenario.summary)) {
      lines.push(
        `| ${metric} | ${formatValue(metric, summary.median)} | ${(summary.spread * 100).toFixed(1)} % |`,
      );
    }

    const coverage = loopCoverageNote(scenario);

    if (coverage !== undefined) lines.push("", coverage);

    for (const error of scenario.errors ?? []) lines.push("", `failed run: ${error}`);

    for (const error of scenario.traceErrors ?? []) lines.push("", `trace not saved: ${error}`);

    for (const file of scenario.traceFiles ?? []) lines.push("", `trace: ${file}`);
  }

  process.stdout.write(`${lines.join("\n")}\n`);
}

function compare(args: ReadonlyArray<string>): void {
  const { rest, named } = flags(args);

  const [
    a = usage("compare needs two results files"),
    b = usage("compare needs two results files"),
  ] = rest;

  const threshold = Number(named.get("threshold") ?? 0.05);

  process.stdout.write(
    compareTable(readResults(a), readResults(b), threshold, !named.has("changed")),
  );
}

const commands = {
  run: runCommand,
  compare: async (args: ReadonlyArray<string>) => compare(args),
  show: async (args: ReadonlyArray<string>) => show(args),
  list: async () =>
    process.stdout.write(
      `${SCENARIOS.map((s) => `${s.name.padEnd(14)}${s.quick ? "quick  " : "       "}${s.summary}`).join("\n")}\n`,
    ),
  help: async () => process.stdout.write(`${USAGE}\n`),
} satisfies Readonly<Record<string, (args: ReadonlyArray<string>) => Promise<unknown>>>;

const isCommand = (name: string): name is keyof typeof commands => Object.hasOwn(commands, name);

const [name = "help", ...args] = process.argv.slice(2);

try {
  if (!isCommand(name)) usage(`unknown command ${name}\n\n${USAGE}`);

  await commands[name](args);
} catch (error) {
  if (!(error instanceof UsageError || error instanceof DriveError)) throw error;
  process.stderr.write(`perf: ${error.message}\n`);
  process.exit(1);
}
