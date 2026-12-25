import { Schema } from "effect";
import catalog from "./budgets.json" with { type: "json" };

const Platform = Schema.Literals(["darwin", "linux", "win32"]);

interface MachineProfile {
  readonly platform: typeof Platform.Type;
  readonly cpu: RegExp;
  readonly memoryGb: number;
}

/** Named after the hardware, so anyone with the same machine can use a profile. */
export const MACHINES = {
  "macos-m1-max-64gb": { platform: "darwin", cpu: /Apple M1 Max/, memoryGb: 64 },
} as const satisfies Readonly<Record<string, MachineProfile>>;

export type MachineName = keyof typeof MACHINES;

const limits = {
  why: Schema.String,
  max: Schema.Finite,
  platforms: Schema.optionalKey(
    Schema.Struct({
      darwin: Schema.optionalKey(Schema.Finite),
      linux: Schema.optionalKey(Schema.Finite),
      win32: Schema.optionalKey(Schema.Finite),
    }),
  ),
  waiver: Schema.optionalKey(Schema.Struct({ issue: Schema.String, ceiling: Schema.Finite })),
};

const scenario = { scenario: Schema.String, metric: Schema.String };
const timingOnly = Schema.optionalKey(Schema.Boolean);

const Bundle = Schema.Struct({
  ...limits,
  kind: Schema.Literal("bundle"),
  name: Schema.String,
  source: Schema.Union([
    Schema.Struct({ file: Schema.String }),
    Schema.Struct({ entry: Schema.String, lazy: Schema.optionalKey(Schema.String) }),
  ]),
});

const Count = Schema.Struct({ ...limits, ...scenario, kind: Schema.Literal("count"), timingOnly });

const Bytes = Schema.Struct({
  ...limits,
  ...scenario,
  kind: Schema.Literal("bytes"),
  timingOnly,
  tolerance: Schema.optionalKey(Schema.Finite),
});

const Machine = Schema.Struct({
  ...limits,
  ...scenario,
  kind: Schema.Literal("machine"),
  machine: Schema.Literals(Object.keys(MACHINES)),
});

const Query = Schema.Struct({ ...limits, kind: Schema.Literal("query"), statement: Schema.String });

const Budget = Schema.Union([Bundle, Count, Bytes, Machine, Query]);

const Catalog = Schema.Struct({
  budgets: Schema.Array(Budget),
  zeroScanOperations: Schema.Array(Schema.String),
});

export type Budget = typeof Budget.Type;

export type BundleBudget = typeof Bundle.Type;

export type CountBudget = typeof Count.Type;

export type MachineBudget = typeof Machine.Type;

export const BUDGET_PATH = "tools/perf/budgets.json";

export function decodeBudgets(input: unknown): ReadonlyArray<Budget> {
  const { budgets, zeroScanOperations } = Schema.decodeUnknownSync(Catalog)(input);

  const zeroScan = zeroScanOperations.map((statement): typeof Query.Type => ({
    kind: "query",
    statement,
    max: 0,
    why: "This operation does not need a full table scan.",
  }));

  return [...budgets, ...zeroScan];
}

export const BUDGETS = decodeBudgets(catalog);
