import { expect, test } from "vite-plus/test";
import { BUDGETS, decodeBudgets, MACHINES } from "./budgets.ts";
import { budgetId } from "./check.ts";
import { scenariosFor } from "./checker.ts";
import { SCENARIOS } from "./scenarios/index.ts";

const scenarioNames = new Set(SCENARIOS.map((scenario) => scenario.name));

test("every budget has its own id", () => {
  const ids = BUDGETS.map(budgetId);

  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
});

test("every budget says why its limit is where it is", () => {
  expect(BUDGETS.filter((budget) => budget.why.trim() === "").map(budgetId)).toEqual([]);
});

test("a budget names a scenario that exists", () => {
  const unknown = BUDGETS.flatMap((budget) =>
    "scenario" in budget && !scenarioNames.has(budget.scenario) ? [budgetId(budget)] : [],
  );

  expect(unknown).toEqual([]);
});

test("a metric name carries the unit its budget is written in", () => {
  const wrong = BUDGETS.flatMap((budget) => {
    if (
      budget.kind === "count" &&
      !(budget.metric.endsWith(".count") || budget.metric.endsWith(".messages"))
    )
      return [budgetId(budget)];

    if (budget.kind === "bytes" && !budget.metric.endsWith(".bytes")) return [budgetId(budget)];

    return [];
  });

  expect(wrong).toEqual([]);
});

test("a waiver names an issue and lets the number sit above the goal", () => {
  for (const budget of BUDGETS) {
    if (budget.waiver === undefined) continue;
    expect(budget.waiver.issue, budgetId(budget)).toMatch(/^KVI-\d+$/);
    expect(budget.waiver.ceiling, budgetId(budget)).toBeGreaterThan(budget.max);
  }
});

test("the catalog rejects an unknown machine profile", () => {
  const budget = {
    kind: "machine",
    scenario: "idle",
    metric: "memory.total",
    max: 1,
    why: "test",
  };

  const catalogFor = (machine: string) => ({
    budgets: [{ ...budget, machine }],
    zeroScanOperations: [],
  });

  for (const machine of Object.keys(MACHINES)) {
    expect(decodeBudgets(catalogFor(machine))).toMatchObject([{ machine }]);
  }

  expect(() => decodeBudgets(catalogFor("misspelled"))).toThrow("machine");
});

test("a bundle budget points inside dist", () => {
  for (const budget of BUDGETS) {
    if (budget.kind === "bundle" && "file" in budget.source) {
      expect(budget.source.file, budgetId(budget)).toMatch(/^dist\//);
    }
  }
});

test("check plays the CI scenarios, and timing adds every other scenario a budget names", () => {
  const ci = scenariosFor(BUDGETS, false).map((scenario) => scenario.name);

  expect(ci).toEqual(["startup", "idle", "tabs-10", "tab-events", "restore-50", "keys"]);

  const timing = scenariosFor(BUDGETS, true).map((scenario) => scenario.name);

  expect(timing).toEqual(expect.arrayContaining([...ci, "churn-500", "history-100k", "heavy"]));
});

test("a missing default scenario fails instead of skipping its budget", () => {
  const registry = SCENARIOS.filter((scenario) => scenario.name !== "keys");

  expect(() => scenariosFor(BUDGETS, false, registry)).toThrow("not registered: keys");
});

test("the base catalog decoder rejects malformed measurements", () => {
  expect(() =>
    decodeBudgets({ budgets: [{ kind: "bundle", name: "main" }], zeroScanOperations: [] }),
  ).toThrow();
});
