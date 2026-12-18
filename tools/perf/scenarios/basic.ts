// Startup, an idle browser, and one heavy page.
import { sleep } from "../../drive/session.ts";
import { chromePaints, probeMetrics, sampleMemory } from "../metrics.ts";
import type { Metrics } from "../results.ts";
import type { Scenario } from "./scenario.ts";

/** Startup marks in main, in the order they happen. */
const STARTUP_MARKS = [
  "app-ready",
  "config-applied",
  "window-created",
  "chrome-loaded",
  "first-tab-loaded",
] as const;

export const startup: Scenario = {
  name: "startup",
  summary: "Launch and wait for the first tab.",
  quick: true,
  check: true,
  run: async ({ launch }) => {
    const kvist = await launch();

    await kvist.settle();
    const perf = await kvist.perf();
    const { process: start = 0, ...marks } = perf.main.marks;
    const metrics: Metrics = {};

    for (const name of STARTUP_MARKS) {
      const at = marks[name];

      if (at !== undefined) metrics[`startup.${name}`] = at - start;
    }

    const firstFrame = chromePaints(perf.frames)?.firstFrame;

    if (firstFrame !== null && firstFrame !== undefined)
      metrics["startup.chrome-first-frame"] = firstFrame - start;

    return { ...metrics, ...(await sampleMemory(kvist)) };
  },
};

/** How long the idle window lasts. */
const IDLE_MS = 5_000;

export const idle: Scenario = {
  name: "idle",
  summary: "One blank tab, quiet for 5 s.",
  quick: true,
  check: true,
  run: async ({ launch }) => {
    const kvist = await launch();

    await kvist.settle();
    await kvist.perf(true);
    await sleep(IDLE_MS);
    const window = probeMetrics(await kvist.perf());

    return { ...window, ...(await sampleMemory(kvist)) };
  },
};

export const heavy: Scenario = {
  name: "heavy",
  summary: "Open one generated heavy page.",
  quick: false,
  check: false,
  run: async ({ launch }) => {
    const kvist = await launch();

    await kvist.settle();
    await kvist.perf(true);
    const started = performance.now();

    await kvist.openTab("/heavy");
    await kvist.settle(60_000);
    const load = performance.now() - started;
    const window = probeMetrics(await kvist.perf());

    return { "heavy.load": load, ...window, ...(await sampleMemory(kvist)) };
  },
};
