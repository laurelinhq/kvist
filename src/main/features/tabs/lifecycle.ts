import { Schema } from "effect";
import { TabId } from "../../../shared/schema/browser";
import type { Model } from "./tabs.program";

export function eligible(model: Model, id: TabId): boolean {
  const snapshot = model.snapshots.get(id);

  return (
    snapshot !== undefined &&
    !snapshot.loading &&
    id !== model.activeId &&
    id !== model.fullscreenId &&
    !model.dormant.has(id) &&
    !model.kept.has(id) &&
    !model.busy.has(id)
  );
}

export const UnloadAttempt = Schema.Struct({
  id: TabId,
  period: Schema.Int,
  policy: Schema.NullOr(Schema.Int),
});

export type UnloadAttempt = typeof UnloadAttempt.Type;

export function currentUnload(model: Model, attempt: UnloadAttempt): boolean {
  return (
    model.background.get(attempt.id)?.period === attempt.period &&
    (attempt.policy === null || attempt.policy === model.unloadPolicyRevision)
  );
}

type Memory = Pick<Electron.SystemMemoryInfo, "total" | "free"> &
  Partial<Electron.SystemMemoryInfo>;

export function lowMemory(memory: Memory, platform: NodeJS.Platform): boolean {
  let available = memory.free;

  if (platform === "linux") available = memory.available ?? available;

  if (platform === "darwin") available += memory.purgeable ?? 0;

  return available < memory.total * 0.05;
}

export function due(model: Model, at: number, pressure: boolean) {
  const { unloadAfter, freezeAfter } = model.timers;
  const unload = new Set<TabId>();
  const freeze = new Set<TabId>();
  const candidates: TabId[] = [];

  for (const [id, { since }] of model.background) {
    if (!eligible(model, id)) continue;

    if (pressure && model.timers.pressure) candidates.push(id);

    const age = at - since;

    if (unloadAfter !== null && age >= unloadAfter) unload.add(id);
    else if (freezeAfter !== null && age >= freezeAfter && !model.frozen.has(id)) freeze.add(id);
  }

  // Native checks (such as an unchecked subframe) may rule out the first choice.
  if (unload.size > 0) candidates.length = 0;
  else if (candidates.length > 0) {
    candidates.sort((a, b) => model.background.get(a)!.since - model.background.get(b)!.since);
    freeze.delete(candidates[0]!);
  }

  return { unload, freeze, candidates };
}

export function membership(
  ids: ReadonlySet<TabId>,
  id: TabId,
  present: boolean,
): ReadonlySet<TabId> {
  if (ids.has(id) === present) return ids;
  const copy = new Set(ids);

  if (present) copy.add(id);
  else copy.delete(id);

  return copy;
}
