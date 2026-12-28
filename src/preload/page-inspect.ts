import { reservoir, type Reservoir } from "../shared/perf/stats";
import type { Json, JsonObject, Loop, MsgLog } from "../shared/tea/inspect";

const hasPaths = (value: Json): value is JsonObject | ReadonlyArray<Json> =>
  value !== null && typeof value === "object";

function atPath(model: Json, path?: string): Json {
  if (!path) return model;
  let value = model;

  for (const key of path.split(".")) {
    if (!hasPaths(value)) return null;
    const entry = Object.getOwnPropertyDescriptor(value, key);

    if (entry === undefined) return null;
    value = entry.value;
  }

  return value;
}

export function inspectPage(state: () => Json, busy: () => ReadonlyArray<string>) {
  const perf = process.argv.includes("--kvist-perf");

  if (!perf && !process.argv.includes("--kvist-agent")) return undefined;
  let seq = 0;
  const entries: MsgLog[] = [];
  const samples = new Map<string, Reservoir>();

  const loop: Omit<Loop, "dispatch"> = {
    state: (path) => atPath(state(), path),
    busy,
    log: (since) => entries.filter(({ seq }) => since === undefined || seq > since),
    timings: (reset) => {
      const timings = Object.fromEntries([...samples].map(([key, kept]) => [key, kept.summary()]));

      if (reset) samples.clear();

      return timings;
    },
  };

  // SAFETY: agent main reads these methods only in Electron's isolated preload world.
  const world = globalThis as typeof globalThis & { __kvist?: { loops: { page: typeof loop } } };

  world.__kvist = { loops: { page: loop } };

  return (tag: string, msg: Json, started: number): void => {
    const key = `update:${tag}`;
    let kept = samples.get(key);

    if (kept === undefined) {
      kept = reservoir();
      samples.set(key, kept);
    }

    kept.add(performance.now() - started);

    if (perf) return;

    if (entries.length >= 256) entries.shift();
    entries.push({ seq: ++seq, at: Date.now(), kind: "msg", tag, msg, cmds: [], changed: [] });
  };
}
