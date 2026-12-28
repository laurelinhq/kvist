// Run with `node tools/perf/page-preload.ts [--no-preload]` after building Kvist.
import { statSync } from "node:fs";
import { join } from "node:path";
import { median } from "../../src/shared/perf/stats.ts";
import { root, sleep } from "../drive/session.ts";
import { Kvist } from "./kvist.ts";
import { readMemory } from "./memory.ts";
import { environment, type Metrics, summarizeRuns } from "./results.ts";
import { screenLocked } from "./runner.ts";
import { serveSite } from "./server.ts";

const noPreload = process.argv.includes("--no-preload");

if (noPreload) process.env.KVIST_PERF_NO_PAGE_PRELOAD = "1";

function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("missing sample");

  return value;
}

const armHints = `(() => {
  window.hintFrame = null;
  const observer = new MutationObserver(() => {
    if (![...document.querySelectorAll('div')].some((node) => node.style.zIndex === '2147483647')) return;
    observer.disconnect();
    requestAnimationFrame(() => { window.hintFrame = performance.timeOrigin + performance.now(); });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  return true;
})()`;

async function hint(kvist: Kvist, target: string): Promise<number> {
  await kvist.evaluate(target, armHints);
  await kvist.keys("f", target);
  let frame: unknown;

  await kvist.until(async () => {
    frame = await kvist.evaluate(target, "window.hintFrame");

    return typeof frame === "number";
  });
  const probe = await kvist.perf();

  await kvist.keys("<Esc>", target);
  await kvist.settle();

  return number(frame) - number(probe.main.marks["hint-key"]);
}

async function sample(kvist: Kvist): Promise<Metrics> {
  const id = await kvist.openTab("/blank");
  const target = `tab:${id}`;
  const url = kvist.url("/blank");

  await kvist.settle();

  if ((await kvist.evaluate(target, "location.href")) !== url)
    throw new Error("blank tab did not load");
  await kvist.gc();
  await sleep(3_000);
  const process = (await kvist.processes()).find(({ roles }) => roles.includes(target));

  if (process === undefined) throw new Error("no tab renderer");
  const heap = number(await kvist.evaluate(target, "performance.memory.usedJSHeapSize"));
  const footprint: number[] = [];

  for (let index = 0; index < 3; index++) {
    if (index > 0) await sleep(1_000);
    footprint.push(number(readMemory([process.pid]).perProcess.get(process.pid)));
  }

  const readyTab = `tab:${await kvist.openTab("/preload-ready")}`;
  let ready: unknown;

  await kvist.until(async () => {
    ready = await kvist.evaluate(readyTab, "window.readyAt");

    return typeof ready === "number";
  });

  const metrics = {
    "page.ready": number(ready),
    "heap.tab.used": heap,
    "memory.tab": median(footprint),
  };

  if (noPreload) return metrics;
  const link = `tab:${await kvist.openTab("/page/1")}`;

  await kvist.settle();
  await kvist.evaluate(link, "scrollTo(0, document.body.scrollHeight)");
  await kvist.settle();

  return {
    ...metrics,
    "hint.first": await hint(kvist, link),
    "hint.repeat": await hint(kvist, link),
  };
}

if (screenLocked()) throw new Error("unlock the screen before measuring frames");

const site = await serveSite();
const runs: Metrics[] = [];
let versions = {};

try {
  for (let run = 0; run < 3; run++) {
    const kvist = await Kvist.launch(site, { config: 'adblock = false\n[input]\nmode = "vim"\n' });

    try {
      runs.push(await sample(kvist));
      versions = (await kvist.perf()).main.versions;

      if (screenLocked()) throw new Error("screen locked during measurement");
    } finally {
      await kvist.stop();
    }
  }
} finally {
  await site.close();
}

const bytes = noPreload ? 0 : statSync(join(root, "dist/preload/page.cjs")).size;

process.stdout.write(
  `${JSON.stringify({ environment: environment(root, versions), adblock: false, bytes, runs, summary: summarizeRuns(runs) }, null, 2)}\n`,
);
