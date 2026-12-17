import { expect, test } from "vite-plus/test";
import { Activity } from "../../services/tab-activity";
import { readTab, savedHistory } from "../../session-state";
import { due, eligible, lowMemory } from "./lifecycle";
import { Cmd, init, Msg, strip, update, type Model } from "./tabs.program";

const M = Msg.cases;
const tabs = ["https://a/", "https://b/", "https://c/"].map(readTab);

function ready(): Model {
  const { model } = update(M.SessionTabsRestored.make({ tabs, activeIndex: 2, lazy: false }), init);

  return {
    ...model,
    timers: { unloadAfter: 5000, freezeAfter: 2000, pressure: true },
    background: new Map([
      [1, 100],
      [2, 50],
    ]),
    snapshots: new Map([...model.snapshots].map(([id, tab]) => [id, { ...tab, loading: false }])),
  };
}

test("unload wins at its boundary and pressure takes only the oldest eligible tab", () => {
  const model = ready();
  expect(due(model, 2049, false).freeze.size).toBe(0);
  expect([...due(model, 2050, false).freeze]).toEqual([2]);
  expect([...due(model, 5050, false).unload]).toEqual([2]);
  expect([...due(model, 5050, false).freeze]).toEqual([1]);
  expect(due(model, 200, true).candidates).toEqual([2, 1]);
  expect(update(M.TabTimersChecked.make({ at: 200, pressure: true }), model).cmds).toEqual([
    Cmd.cases.CaptureTab.make({ candidates: [2, 1], manual: false }),
  ]);
  expect(due({ ...model, kept: new Set([2]) }, 200, true).candidates).toEqual([1]);
  expect(
    due({ ...model, timers: { unloadAfter: null, freezeAfter: null, pressure: false } }, 9000, true)
      .unload.size,
  ).toBe(0);
});

test("low memory accounts for reclaimable memory and excludes the threshold", () => {
  const sample = { total: 1000, free: 49 };
  expect(lowMemory(sample, "win32")).toBe(true);
  expect(lowMemory({ ...sample, available: 50 }, "linux")).toBe(false);
  expect(lowMemory({ ...sample, purgeable: 10 }, "darwin")).toBe(false);
});

test("activity blocks manual unload, pressure, idle unloading and freezing", () => {
  let model = ready();

  function protectedNow() {
    expect(eligible(model, 1)).toBe(false);
    expect(update(M.TabUnloadRequested.make({ position: 1 }), model).cmds).toEqual([]);
    expect(due(model, 3000, false).freeze.has(1)).toBe(false);
    expect(due(model, 6000, false).unload.has(1)).toBe(false);
    expect(due({ ...model, kept: new Set([...model.kept, 2]) }, 200, true).candidates.length).toBe(
      0,
    );
  }

  const activity = new Activity((busy) => {
    model = update(M.TabActivityChanged.make({ id: 1, busy }), model).model;
  });

  activity.edits(true);
  protectedNow();
  activity.edits(false);
  activity.playback(true);
  activity.playback(true);
  activity.playback(false);
  protectedNow();
  activity.playback(false);
  const a = activity.download();
  const b = activity.download();
  a();
  protectedNow();
  b();
  const grant = activity.permission(true);
  activity.permission(false)(false);
  protectedNow();
  grant(true);
  protectedNow();
  activity.documentChanged();
  protectedNow();
  activity.edits(false);
  expect(eligible(model, 1)).toBe(true);
  model = { ...model, kept: new Set([1]) };
  protectedNow();
});

test("a late grant releases the prompt without marking the next document as capturing", () => {
  const activity = new Activity(() => {});
  const answer = activity.permission(true);

  activity.documentChanged();
  activity.edits(false);
  expect(activity.busy).toBe(true);
  answer(true);
  expect(activity.busy).toBe(false);
  activity.permission(true)(true);
  expect(activity.busy).toBe(true);
});

test("active, loading and stale targets are never destroyed", () => {
  const model = ready();
  const history = savedHistory(tabs[0]!.url, { entries: [tabs[0]], index: 0 });
  expect(history).not.toBeNull();
  const sleep = M.TabSleepPrepared.make({ id: 1, history, manual: true });
  const active = update(M.TabActivated.make({ id: 1 }), model).model;
  expect(update(sleep, active).cmds).toEqual([]);
  expect(update(M.TabUnloadRequested.make({ position: 1 }), active).cmds).toEqual([]);
  expect(
    update(M.TabSleepPrepared.make({ id: 1, history: null, manual: true }), model).cmds,
  ).toEqual([]);
  const closed = update(M.TabCloseRequested.make({ id: 1 }), model).model;
  expect(update(sleep, closed).model).toBe(closed);
  const result = update(sleep, model);
  expect(result.cmds).toEqual([Cmd.cases.DestroyTabView.make({ id: 1 })]);
  expect(result.model.closed).toEqual([]);
  expect(strip(result.model).tabs[0]?.dormant).toBe(true);
  const woke = update(M.TabSelected.make({ position: 1 }), result.model);
  expect(woke.cmds).toContainEqual(
    Cmd.cases.CreateTabView.make({ id: 1, url: "https://a/", history: history!, restored: true }),
  );
  expect(update(sleep, woke.model).cmds).toEqual([]);
  expect(update(M.TabCloseRequested.make({ id: 1 }), result.model).model.dormant.size).toBe(0);
});

test("reactivation, protection and disabling freeze thaw a frozen view", () => {
  const model = update(M.TabTimersChecked.make({ at: 2050, pressure: false }), ready()).model;

  for (const msg of [
    M.TabActivated.make({ id: 2 }),
    M.TabActivityChanged.make({ id: 2, busy: true }),
    M.TabsConfigured.make({ homepage: "https://a/", focusPage: true, timers: init.timers }),
  ]) {
    const result = update(msg, model);
    expect(result.model.frozen.has(2)).toBe(true);
    expect(result.cmds).toContainEqual(Cmd.cases.SetFrozen.make({ id: 2, frozen: false }));
    const thawed = update(M.TabThawed.make({ id: 2 }), result.model);
    expect(thawed.model.frozen.has(2)).toBe(false);
  }
});

test("a failed resume leaves the active tab marked so selecting it retries", () => {
  const { model } = update(M.TabTimersChecked.make({ at: 2050, pressure: false }), ready());
  const select = M.TabActivated.make({ id: 2 });
  const activated = update(select, model);
  const failed = update(M.TabThawFailed.make({ id: 2 }), activated.model);
  const retried = update(select, failed.model);

  expect(failed.model.frozen.has(2)).toBe(true);
  expect(failed.msgs).toHaveLength(1);
  expect(retried.cmds).toContainEqual(Cmd.cases.SetFrozen.make({ id: 2, frozen: false }));
  const thawed = update(M.TabThawed.make({ id: 2 }), retried.model);
  expect(update(select, thawed.model).cmds).not.toContainEqual(
    Cmd.cases.SetFrozen.make({ id: 2, frozen: false }),
  );
});
