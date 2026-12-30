import { heavy, idle, startup } from "./basic.ts";
import { history100k, keys } from "./input.ts";
import { overlays } from "./overlays.ts";
import type { Scenario } from "./scenario.ts";
import { churn500, restore50, tabEvents, tabs10, tabs50 } from "./tabs.ts";

export type { RunContext, Scenario } from "./scenario.ts";

/** Every scenario, in the order a full run plays them. */
export const SCENARIOS: ReadonlyArray<Scenario> = [
  startup,
  idle,
  heavy,
  tabs10,
  tabs50,
  tabEvents,
  restore50,
  history100k,
  keys,
  ...overlays,
  churn500,
];
