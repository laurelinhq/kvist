// Keys in normal mode, and typing in the omnibox against a large history.
import {
  chromePaints,
  keyToScreen,
  probeMetrics,
  summaryMetrics,
  valueMetrics,
} from "../metrics.ts";
import type { Metrics } from "../results.ts";
import { seedHistory } from "../seed.ts";
import { type Scenario, VIM_CONFIG } from "./scenario.ts";

const BURST = 200;
const TOGGLES = 30;

export const keys: Scenario = {
  name: "keys",
  summary: `${BURST} × j on a long page, then ${TOGGLES} × i and <Esc>.`,
  quick: true,
  run: async ({ launch }) => {
    const kvist = await launch({ config: VIM_CONFIG });

    await kvist.settle();
    await kvist.openTab("/long");
    await kvist.settle();

    await kvist.perf(true);
    const started = performance.now();

    await kvist.keys("j".repeat(BURST), "tab");
    await kvist.settle();
    const burst = performance.now() - started;
    const scroll = await kvist.perf(true);
    const main = scroll.loops.main ?? {};

    const metrics: Metrics = {
      "keys.burst": burst,
      ...summaryMetrics("keys.update", main["update:KeyPressed"]),
      ...probeMetrics(scroll),
    };

    for (let i = 0; i < TOGGLES; i++) {
      await kvist.keys("i", "tab");
      await kvist.settle();
      await kvist.keys("<Esc>", "tab");
      await kvist.settle();
    }

    const toggles = await kvist.perf();
    const { latencies, missed } = keyToScreen(toggles.main.keys, chromePaints(toggles).frames);

    return {
      ...metrics,
      "clock.roundTrip": toggles.frames?.clock.roundTrip ?? 0,
      ...valueMetrics("keys.screen", latencies),
      "keys.screen.missed.count": missed,
    };
  },
};

const HISTORY_ROWS = 100_000;

const REFOCUS = `(() => {
  const input = document.querySelector(".kv-omnibox__input");
  input?.blur();
  input?.focus();
  return input !== null && document.activeElement === input;
})()`;

/** Typed one key at a time. Each key that leaves a non-empty draft asks for completions. */
const QUERIES = ["guide1", "notes2"] as const;

export const history100k: Scenario = {
  name: "history-100k",
  summary: `Seed ${HISTORY_ROWS} history rows, then type in the omnibox.`,
  quick: false,
  run: async ({ launch }) => {
    const kvist = await launch();

    await kvist.settle();
    await kvist.relaunch((dir) => seedHistory(dir, HISTORY_ROWS));
    await kvist.settle();
    await kvist.perf(true);

    const asked = async (): Promise<number> =>
      (await kvist.perf()).main.timers["completion.omnibox"]?.count ?? 0;

    for (const query of QUERIES) {
      // Focusing selects the whole draft, so the first key replaces it.
      const focused = await kvist.evaluate("chrome", REFOCUS);

      if (focused !== true) throw new Error("the omnibox did not take focus");
      await kvist.settle();

      for (const key of query) {
        const before = await asked();

        await kvist.keys(key, "chrome");
        await kvist.until(async () => (await asked()) > before, 5_000);
      }
    }

    const perf = await kvist.perf();

    return {
      ...summaryMetrics("completion.omnibox", perf.main.timers["completion.omnibox"]),
      ...summaryMetrics("history.search", perf.main.timers["history.search"]),
      ...summaryMetrics("bookmarks.search", perf.main.timers["bookmarks.search"]),
      "eld.max": perf.main.eventLoopDelay.max,
      "eld.p99": perf.main.eventLoopDelay.p99,
    };
  },
};
