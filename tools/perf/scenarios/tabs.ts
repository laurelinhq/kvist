// Many tabs: opening them, restoring them, and opening and closing them for a long time.
import { Schema } from "effect";
import { BrowserState } from "../../../src/shared/schema/browser.ts";
import type { Kvist } from "../kvist.ts";
import { probeMetrics, sampleMemory, summaryMetrics } from "../metrics.ts";
import type { Metrics } from "../results.ts";
import { verifySavedTabs } from "../seed.ts";
import type { Scenario } from "./scenario.ts";

/** Opens `count` light pages, each in the background but the last, and returns their ids. */
async function openPages(kvist: Kvist, count: number, from = 0): Promise<number[]> {
  const ids: number[] = [];

  for (let i = 0; i < count; i++) {
    ids.push(await kvist.openTab(`/page/${from + i}`, i < count - 1));
  }

  return ids;
}

const RAF_SCRIPT = `new Promise((done) => {
  let frames = 0;
  const count = () => { frames++; requestAnimationFrame(count); };
  requestAnimationFrame(count);
  setTimeout(() => done(frames), 1000);
})`;

const TIMER_SCRIPT = `new Promise((done) => {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  setTimeout(() => { clearInterval(timer); done(ticks); }, 2000);
})`;

/**
 * Whether a hidden tab is throttled: it should say `hidden`, paint no frames,
 * and run a 10 ms timer about once a second rather than 200 times in 2 s.
 */
async function hiddenTab(kvist: Kvist, id: number): Promise<Metrics> {
  const target = `tab:${id}`;
  const state = await kvist.evaluate(target, "document.visibilityState");

  return {
    "hidden.visible.count": state === "hidden" ? 0 : 1,
    "hidden.raf.count": Number(await kvist.evaluate(target, RAF_SCRIPT)),
    "hidden.timer.count": Number(await kvist.evaluate(target, TIMER_SCRIPT)),
  };
}

function tabs(count: number, quick: boolean): Scenario {
  return {
    name: `tabs-${count}`,
    summary: `Open ${count} light pages.`,
    quick,
    run: async ({ launch }) => {
      const kvist = await launch();

      await kvist.settle();
      await kvist.perf(true);
      const started = performance.now();
      const ids = await openPages(kvist, count);

      await kvist.settle(120_000);
      const open = performance.now() - started;
      const window = probeMetrics(await kvist.perf());
      const memory = await sampleMemory(kvist);
      // Measured last: evaluating in a tab attaches the debugger to it.
      const hidden = await hiddenTab(kvist, ids[0]!);

      return { "tabs.open": open, ...window, ...memory, ...hidden };
    },
  };
}

export const tabs10 = tabs(10, true);
export const tabs50 = tabs(50, false);

const EVENTS = 500;

async function browser(kvist: Kvist) {
  return Schema.decodeUnknownSync(BrowserState)(await kvist.state("chrome", "main.browser"));
}

export const tabEvents: Scenario = {
  name: "tab-events",
  summary: "Retitle the same live tab 500 times at 10, 50 and 200 tabs.",
  quick: false,
  run: async ({ launch }) => {
    const kvist = await launch();
    await kvist.settle();
    const initial = await browser(kvist);
    const target = initial.tabs[0]!;

    const retitle = (i: number) =>
      kvist.dispatch("main", {
        _tag: "TabChanged",
        id: target.id,
        state: { ...target, title: `Title ${i % 2}` },
      });

    const metrics: Metrics = {};
    const sizes: number[] = [];
    let count = initial.tabs.length;

    for (const size of [10, 50, 200]) {
      await kvist.dispatch("main", {
        _tag: "SessionTabsRestored",
        lazy: true,
        activeIndex: 0,
        tabs: Array.from({ length: size - count }, (_, i) => ({
          url: kvist.url(`/page/${count + i}`),
          title: "Page",
          favicon: null,
          history: null,
        })),
      });
      count = size;
      await kvist.settle();

      for (let i = 0; i < 20; i++) await retitle(i);
      await kvist.settle();
      await kvist.perf(true);

      for (let i = 0; i < EVENTS; i++) await retitle(i);
      await kvist.settle();
      const probe = await kvist.perf();
      const state = await browser(kvist);
      const dispatch = probe.loops.main?.["dispatch:TabChanged"];
      const chrome = probe.loops.chrome;

      const delivered =
        (chrome?.["update:StateChanged"]?.count ?? 0) +
        (chrome?.["update:TabsPatched"]?.count ?? 0);

      const sent = probe.main.counters["tabs.events"];
      const bytes = probe.main.counters["tabs.bytes"];

      if (
        state.tabs.length !== size ||
        state.tabs.find(({ id }) => id === target.id)?.title !== "Title 1" ||
        dispatch?.count !== EVENTS ||
        delivered !== EVENTS ||
        sent !== EVENTS ||
        !bytes
      )
        throw new Error(
          `At ${size} tabs: ${dispatch?.count} dispatched, ${sent} sent, ${delivered} delivered, ${bytes} bytes`,
        );
      sizes.push(bytes / EVENTS);
      metrics[`tabs.${size}.event.bytes`] = bytes / EVENTS;
      Object.assign(metrics, summaryMetrics(`tabs.${size}.dispatch`, dispatch));
    }

    metrics["tabs.event.spread.bytes"] = Math.max(...sizes) - Math.min(...sizes);

    return metrics;
  },
};

const RESTORED = 50;

export const restore50: Scenario = {
  name: `restore-${RESTORED}`,
  summary: `Open ${RESTORED} tabs, quit, relaunch and restore them.`,
  quick: false,
  run: async ({ launch }) => {
    const kvist = await launch();

    await kvist.settle();

    const initial = Schema.decodeUnknownSync(BrowserState)(
      await kvist.state("chrome", "main.browser"),
    );

    await openPages(kvist, RESTORED);

    for (const tab of initial.tabs) await kvist.closeTab(tab.id);
    await kvist.settle(120_000);

    const expected = Schema.decodeUnknownSync(BrowserState)(
      await kvist.state("chrome", "main.browser"),
    );

    await kvist.relaunch((profile) => verifySavedTabs(profile, expected));

    let prompt: number | undefined;

    await kvist.until(async () => {
      const queue = await kvist.state("main", "prompts.queue");

      prompt = Array.isArray(queue)
        ? queue.find((pending) => pending?.kind === "session-restore")?.id
        : undefined;

      return prompt !== undefined;
    });
    await kvist.perf(true);
    const started = performance.now();

    await kvist.dispatch("main", { _tag: "PromptAnswered", id: prompt, allow: true });
    await kvist.settle(180_000);
    const restore = performance.now() - started;
    const probe = await kvist.perf();
    const window = probeMetrics(probe);

    const actual = Schema.decodeUnknownSync(BrowserState)(
      await kvist.state("chrome", "main.browser"),
    );

    const roles = (await kvist.processes())
      .flatMap((process) => process.roles)
      .filter((role) => role.startsWith("tab:"));

    if (
      actual.tabs.length !== RESTORED ||
      actual.tabs.filter((tab) => tab.dormant).length !== RESTORED - 1 ||
      actual.tabs.some(
        (tab, i) =>
          tab.url !== expected.tabs[i]?.url ||
          (tab.id === actual.activeId) !== (expected.tabs[i]?.id === expected.activeId),
      ) ||
      roles.length !== 1 ||
      roles[0] !== `tab:${actual.activeId}` ||
      probe.main.counters["tab.created"] !== 1
    )
      throw new Error(
        "Lazy restore must create just the active tab view and preserve the other 49 tabs",
      );

    return { "restore.load": restore, ...window, ...(await sampleMemory(kvist)) };
  },
};

const CHURNED = 500;
const BATCH = 10;

/** The metrics whose growth over the run means a leak. */
const LEAK_METRICS = [
  "memory.main",
  "memory.chrome",
  "heap.main.used",
  "heap.chrome.used",
  "webContents.count",
  "processes.count",
] as const;

const deltaName = (metric: string): string =>
  metric.endsWith(".count")
    ? `${metric.replace(/\.count$/, "")}.delta.count`
    : metric.startsWith("memory.")
      ? `memory.delta.${metric.slice("memory.".length)}`
      : `heap.delta.${metric.slice("heap.".length)}`;

export const churn500: Scenario = {
  name: `churn-${CHURNED}`,
  summary: `Open and close ${CHURNED} tabs, ${BATCH} at a time; compare memory with the start.`,
  quick: false,
  run: async ({ launch }) => {
    const kvist = await launch();
    const baseline = await sampleMemory(kvist);
    const started = performance.now();

    for (let opened = 0; opened < CHURNED; opened += BATCH) {
      const ids = await openPages(kvist, BATCH, opened);

      await kvist.settle(60_000);

      for (const id of ids) await kvist.closeTab(id);
      await kvist.settle(60_000);
    }

    const churn = performance.now() - started;
    const after = await sampleMemory(kvist);
    const deltas: Metrics = {};

    for (const metric of LEAK_METRICS) {
      deltas[deltaName(metric)] = (after[metric] ?? 0) - (baseline[metric] ?? 0);
    }

    return { "churn.batch": churn / (CHURNED / BATCH), ...deltas, ...after };
  },
};
