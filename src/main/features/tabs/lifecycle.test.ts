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
      [1, { since: 100, period: 1 }],
      [2, { since: 50, period: 2 }],
    ]),
    nextBackgroundPeriod: 3,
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
  expect(due(model, 5050, true).candidates).toEqual([1]);
  expect(update(M.TabTimersChecked.make({ at: 200, pressure: true }), model).cmds).toEqual([
    Cmd.cases.CaptureTimedTabs.make({
      idle: [],
      pressure: [
        { id: 2, period: 2, policy: 0 },
        { id: 1, period: 1, policy: 0 },
      ],
    }),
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

  const activity = new Activity((busy, edited) => {
    model = update(M.TabActivityChanged.make({ id: 1, busy, edited }), model).model;
  });

  activity.edits(true);
  protectedNow();
  expect(model.edited.has(1)).toBe(true);
  activity.edits(false);
  expect(model.edited.has(1)).toBe(false);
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
  const attempt = { id: 1, period: 1, policy: null };
  const sleep = M.TabSleepPrepared.make({ attempt, history });
  const active = update(M.TabActivated.make({ id: 1 }), model).model;
  expect(update(sleep, active).cmds).toEqual([]);
  expect(update(M.TabUnloadRequested.make({ position: 1 }), active).cmds).toEqual([]);
  expect(update(M.TabSleepPrepared.make({ attempt, history: null }), model).cmds).toEqual([]);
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

test("an earlier unload reply cannot carry over to a new background period", () => {
  const model = ready();
  const foreground = update(M.TabActivated.make({ id: 1 }), model).model;
  const switched = update(M.TabActivated.make({ id: 3 }), foreground).model;
  const background = update(M.TabBackgrounded.make({ id: 1, at: 100 }), switched).model;
  const history = savedHistory(tabs[0]!.url, { entries: [tabs[0]], index: 0 });

  expect(eligible(background, 1)).toBe(true);

  for (const policy of [null, 0]) {
    const reply = M.TabSleepPrepared.make({ attempt: { id: 1, period: 1, policy }, history });
    expect(update(reply, background).cmds).toEqual([]);
  }

  const fresh = M.TabSleepPrepared.make({ attempt: { id: 1, period: 3, policy: null }, history });
  expect(update(fresh, background).cmds).toEqual([Cmd.cases.DestroyTabView.make({ id: 1 })]);
});

test.each([false, true])(
  "config changes revoke pending automatic unloads with pressure=%s",
  (pressure) => {
    const model = ready();
    const at = pressure ? 100 : 6000;

    const command = update(M.TabTimersChecked.make({ at, pressure }), model).cmds.find(
      Cmd.guards.CaptureTimedTabs,
    )!;

    const attempt = (pressure ? command.pressure : command.idle)[0]!;

    const history = savedHistory(tabs[attempt.id - 1]!.url, {
      entries: [tabs[attempt.id - 1]],
      index: 0,
    });

    const reply = M.TabSleepPrepared.make({ attempt, history });

    const configure = (timers: Model["timers"]) =>
      M.TabsConfigured.make({ homepage: model.homepage, focusPage: true, timers });

    const timers = pressure
      ? { ...model.timers, pressure: false }
      : { ...model.timers, unloadAfter: null };

    const changed = update(configure(timers), model).model;
    const reenabled = update(configure(model.timers), changed).model;
    const manual = M.TabSleepPrepared.make({ attempt: { ...attempt, policy: null }, history });

    expect(update(reply, model).cmds).toEqual([Cmd.cases.DestroyTabView.make({ id: attempt.id })]);
    expect(update(reply, changed).cmds).toEqual([]);
    expect(update(reply, reenabled).cmds).toEqual([]);
    expect(update(manual, changed).cmds).toEqual([
      Cmd.cases.DestroyTabView.make({ id: attempt.id }),
    ]);
  },
);

test("reactivation, protection and disabling freeze thaw a frozen view", () => {
  const model = update(M.TabTimersChecked.make({ at: 2050, pressure: false }), ready()).model;

  for (const msg of [
    M.TabActivated.make({ id: 2 }),
    M.TabActivityChanged.make({ id: 2, busy: true, edited: false }),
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
