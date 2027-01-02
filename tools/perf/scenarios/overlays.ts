import { calibrateClock, epochNow, type Kvist, type ProcessInfo } from "../kvist.ts";
import { sampleMemory } from "../metrics.ts";
import type { Metrics } from "../results.ts";
import { type Scenario, VIM_CONFIG } from "./scenario.ts";

type Surface = "overlay" | "palette" | "setup";

const paint = `(() => {
  const mark = performance.getEntriesByName("kvist-surface").at(-1);
  return mark && document.visibilityState === "visible" ? performance.timeOrigin + mark.startTime : 0;
})()`;

async function open(kvist: Kvist, name: Surface, stage: "cold" | "warm"): Promise<Metrics> {
  if (name === "overlay") {
    await kvist.keys(":", "tab");
    await kvist.settle();
  }

  if (stage === "warm") await kvist.evaluate(name, 'performance.clearMarks("kvist-surface")');
  const start = epochNow();

  if (name === "setup") await kvist.command("setup");
  else if (name === "palette") await kvist.keys("o", "tab");
  else await kvist.keys("z", "chrome");

  let paintedAt = 0;
  await kvist
    .until(async () => {
      const at = await kvist.evaluate(name, paint).catch(() => 0);

      if (typeof at !== "number" || at <= 0) return false;
      paintedAt = at;

      return true;
    })
    .catch(async (cause: Error) => {
      const state = await kvist
        .evaluate(
          name,
          '[document.visibilityState, document.body.innerText.slice(0,100), performance.getEntriesByName("kvist-surface")]',
        )
        .catch(String);

      throw new Error(`${name} paint missing: ${JSON.stringify(state)}`, { cause });
    });

  const clock = await calibrateClock(() =>
    kvist.evaluate(name, "performance.timeOrigin + performance.now()"),
  );

  const elapsed = paintedAt - clock.offset - start;

  if (elapsed < -clock.roundTrip / 2) throw new Error(`${name} painted before the request`);

  return {
    [`open.${stage}`]: Math.max(0, elapsed),
    [`clock.${stage}.offset`]: clock.offset,
    [`clock.${stage}.roundTrip`]: clock.roundTrip,
  };
}

async function close(kvist: Kvist, name: Surface): Promise<void> {
  if (name === "setup") await kvist.cancelSetup();
  else if (name === "overlay") await kvist.keys("<Esc><Esc>", "chrome");
  else await kvist.keys("<Esc>", name);
  await kvist.settle();
}

const roles = ["chrome", "overlay", "palette", "setup"];

export function uiProcessCount(
  processes: ReadonlyArray<ProcessInfo>,
  expected: ReadonlyArray<string>,
): number {
  const ui = processes.filter((p) => p.roles.some((role) => roles.includes(role)));

  for (const role of expected) {
    if (!ui.some((p) => p.pid > 0 && p.roles.includes(role))) throw new Error(`missing ${role}`);
  }

  const count = new Set(ui.map((p) => p.pid)).size;

  if (count !== 1) throw new Error(`expected one UI process, found ${count}`);

  return count;
}

async function footprint(kvist: Kvist, stage: string, shown?: Surface): Promise<Metrics> {
  const memory = await sampleMemory(kvist, { quiet: 1000, gap: 250 });
  const count = uiProcessCount(await kvist.processes(), shown ? ["chrome", shown] : ["chrome"]);

  if (memory["memory.unread.count"] !== 0) throw new Error("unread process footprint");

  return {
    [`ui.${stage}.count`]: count,
    [`memory.${stage}.chrome`]: memory["memory.chrome"]!,
    [`memory.${stage}.ui`]: roles.reduce((sum, role) => sum + (memory[`memory.${role}`] ?? 0), 0),
    [`memory.${stage}.gpu`]: memory["memory.gpu"]!,
  };
}

function scenario(name: Surface): Scenario {
  return {
    name: `ui-${name}`,
    summary: `First and repeated ${name} opens, UI and GPU footprint.`,
    quick: false,
    run: async ({ launch }) => {
      const layout = name === "palette" ? '[layout.omnibox]\nregion = "floating"\n' : "";
      const kvist = await launch({ config: VIM_CONFIG + layout });
      const idle = await footprint(kvist, "idle");
      const cold = await open(kvist, name, "cold");
      const visible = await footprint(kvist, "visible", name);
      await close(kvist, name);
      const hidden = await footprint(kvist, "hidden", name);
      const warm = await open(kvist, name, "warm");
      await close(kvist, name);

      return { ...idle, ...visible, ...hidden, ...cold, ...warm };
    },
  };
}

export const overlays = [scenario("overlay"), scenario("palette"), scenario("setup")];
