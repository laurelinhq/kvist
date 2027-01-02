import { describe, expect, test } from "vite-plus/test";
import { TabPatch, type TabState } from "../../../shared/schema/browser";
import { readTab, savedHistory } from "../../session-state";
import { warn } from "../messages/messages.program";
import { Msg as VimMsg } from "../vim/vim.program";
import {
  CLOSED_TABS_KEPT,
  Cmd,
  init,
  isHomepage,
  layout,
  type Model,
  Msg,
  sessionTabs,
  strip,
  tabPatches,
  untouchedHomepage,
  update,
} from "./tabs.program";

const M = Msg.cases;
const C = Cmd.cases;

function run(msgs: ReadonlyArray<Msg>, model: Model = init) {
  const cmds: Cmd[] = [];
  const follow: unknown[] = [];

  for (const msg of msgs) {
    const result = update(msg, model);

    model = result.model;
    cmds.push(...result.cmds);
    follow.push(...result.msgs);
  }

  return { model, cmds, follow };
}

const open = (url?: string, background = false, after?: number) =>
  M.TabOpenRequested.make({ url, after, background, origin: null, opener: null });

const content = { x: 0, y: 40, width: 800, height: 560 };
const windowRect = { x: 0, y: 0, width: 800, height: 600 };

const ready = run([
  M.ContentRectMeasured.make({ rect: content, radius: 11 }),
  M.WindowResized.make({ rect: windowRect }),
]).model;

describe("tab patches", () => {
  const P = TabPatch.cases;
  const two = run([open("https://a/"), open("https://b/")]).model;

  test("only changed fields cross the wire, including a cleared icon", () => {
    const state = { ...two.snapshots.get(1)!, favicon: "icon" };
    const next = run([M.TabChanged.make({ id: 1, state })], two).model;
    expect(tabPatches(two, next)).toEqual([
      P.TabChanged.make({ id: 1, fields: { favicon: "icon" } }),
    ]);
    expect(tabPatches(next, two)).toEqual([
      P.TabChanged.make({ id: 1, fields: { favicon: null } }),
    ]);
    expect(
      tabPatches(next, run([M.TabChanged.make({ id: 1, state: { ...state } })], next).model),
    ).toEqual([]);
    expect(tabPatches(two, run([M.WindowResized.make({ rect: windowRect })], two).model)).toEqual(
      [],
    );
  });

  test("reports final insertion positions and updates selection last", () => {
    const next = run(
      [M.TabCloseRequested.make({ id: 1 }), M.TabReopenRequested.make({})],
      two,
    ).model;

    expect(tabPatches(two, next)).toEqual([
      P.TabRemoved.make({ id: 1 }),
      P.TabAdded.make({ index: 0, tab: strip(next).tabs[0]! }),
      P.ActiveChanged.make({ activeId: 3 }),
    ]);
  });

  test("waking a restored tab clears dormancy explicitly", () => {
    const asleep = run([
      M.SessionTabsRestored.make({
        tabs: [readTab("https://a/"), readTab("https://b/")],
        activeIndex: 0,
        lazy: true,
      }),
    ]).model;

    const awake = run([M.TabActivated.make({ id: 2 })], asleep).model;
    expect(tabPatches(asleep, awake)).toEqual([
      P.TabChanged.make({ id: 2, fields: { loading: true, dormant: false } }),
      P.ActiveChanged.make({ activeId: 2 }),
    ]);
  });
});

describe("the collection", () => {
  test("a new tab is created, made active and focused; the homepage when no URL is given", () => {
    const { model, cmds } = run([open()], ready);

    expect(model.order).toEqual([1]);
    expect(model.activeId).toBe(1);
    expect(cmds).toContainEqual(C.CreateTabView.make({ id: 1, url: init.homepage }));
    expect(cmds).toContainEqual(C.FocusTab.make({ id: 1 }));
  });

  test("a background tab is created without taking over", () => {
    const { model } = run([open("https://a/"), open("https://b/", true)], ready);

    expect(model.activeId).toBe(1);
    expect(strip(model).tabs.map((tab) => tab.id)).toEqual([1, 2]);
  });

  test("a tab opened from a page goes next to its opener", () => {
    const { model } = run(
      [open("https://a/"), open("https://b/"), open("https://c/", true, 1)],
      ready,
    );

    expect(model.order).toEqual([1, 3, 2]);
  });

  test("a scheme the desktop owns is handed to the prompts, not loaded", () => {
    const { model, cmds } = run([open("bankid:///?x")], ready);

    expect(model.order).toEqual([]);
    expect(cmds).toEqual([
      C.RequestExternal.make({
        url: "bankid:///?x",
        scheme: "bankid",
        origin: null,
        selfInitiated: true,
        opener: null,
      }),
    ]);
  });

  test("a typed host:port is a host, not a scheme", () => {
    expect(run([open("localhost:3000")], ready).model.order).toEqual([1]);
  });

  test("closing the active tab hands over to its neighbour; the last one closes the window", () => {
    const three = run([open("https://a/"), open("https://b/"), open("https://c/")], ready).model;

    const closed = run(
      [M.TabActivated.make({ id: 2 }), M.TabCloseRequested.make({ id: 2 })],
      three,
    );

    expect(closed.model.activeId).toBe(3);
    expect(closed.cmds).toContainEqual(C.DestroyTabView.make({ id: 2 }));

    const last = run(
      [M.TabCloseRequested.make({ id: 1 }), M.TabCloseRequested.make({ id: 3 })],
      closed.model,
    );

    expect(last.cmds).toContainEqual(C.CloseWindow.make({}));
  });

  test("a tab that died on its own leaves without a view to destroy", () => {
    const { cmds } = run(
      [open("https://a/"), open("https://b/"), M.TabDied.make({ id: 1 })],
      ready,
    );

    expect(cmds).not.toContainEqual(C.DestroyTabView.make({ id: 1 }));
  });

  test("gt and gT wrap around", () => {
    const three = run([open("https://a/"), open("https://b/"), open("https://c/")], ready).model;

    expect(run([M.TabStepped.make({ offset: 1 })], three).model.activeId).toBe(1);
    expect(run([M.TabStepped.make({ offset: -1 })], three).model.activeId).toBe(2);
  });

  test("selecting by position counts from 1, and last is the last tab", () => {
    const three = run([open("https://a/"), open("https://b/"), open("https://c/")], ready).model;

    const select = (position: number | "last") =>
      run([M.TabSelected.make({ position })], three).model;

    expect(select(1).activeId).toBe(1);
    expect(select(2).activeId).toBe(2);
    expect(run([M.TabSelected.make({ position: "last" })], select(1)).model.activeId).toBe(3);
    expect(select(4)).toBe(three);
    expect(select(0)).toBe(three);
  });

  test("activating hands the keyboard back with the page's own editable state", () => {
    const two = run([open("https://a/"), open("https://b/")], ready).model;

    const typing = run(
      [M.TabEditableChanged.make({ id: 1, editable: true, focused: false })],
      two,
    ).model;

    expect(run([M.TabActivated.make({ id: 1 })], typing).follow).toContainEqual(
      VimMsg.cases.EditableChanged.make({ editable: true }),
    );
  });

  test("a background tab's focus change does not drag mode with it", () => {
    const two = run([open("https://a/"), open("https://b/")], ready).model;
    const changed = M.TabEditableChanged.make({ id: 1, editable: true, focused: true });

    expect(run([changed], two).follow).toEqual([]);
  });

  test("the saved session is every URL in order, and which one was active", () => {
    const { model } = run(
      [open("https://a/"), open("https://b/"), M.TabActivated.make({ id: 1 })],
      ready,
    );

    expect(sessionTabs(model, () => null)).toMatchObject({
      tabs: [{ url: "https://a/" }, { url: "https://b/" }],
      activeIndex: 0,
    });
    expect(sessionTabs(init, () => null)).toEqual({ tabs: [], activeIndex: 0 });
  });

  test("a tab with no address is left out, and the selection moves with the rest", () => {
    const { model } = run([open("https://a/"), open(""), open("https://b/")], ready);
    const saved = (id: number) => sessionTabs({ ...model, activeId: id });

    expect(saved(3).tabs.map((tab) => tab.url)).toEqual(["https://a/", "https://b/"]);
    expect([1, 2, 3].map((id) => saved(id).activeIndex)).toEqual([0, 1, 1]);
    expect(sessionTabs(run([open("")], ready).model)).toEqual({ tabs: [], activeIndex: 0 });
  });

  test("a save while running leaves out history and icons", () => {
    const url = "https://a/";
    const history = savedHistory(url, { entries: [{ url, title: "A" }], index: 0 });
    const { model } = run([open(url)], ready);
    const snapshot = { ...model.snapshots.get(1)!, title: "A", favicon: "https://a/icon" };

    const asleep = {
      ...model,
      snapshots: new Map([[1, snapshot]]),
      dormant: new Map([[1, history]]),
    };

    expect(sessionTabs(asleep).tabs).toEqual([{ url, title: "A", favicon: null, history: null }]);
  });
});

describe("the untouched homepage", () => {
  const fresh = run([open()], ready).model;

  const changed = (fields: Partial<TabState>) =>
    run([M.TabChanged.make({ id: 1, state: { ...fresh.snapshots.get(1)!, ...fields } })], fresh)
      .model;

  test("is the only tab, still where Kvist opened it", () => {
    expect(untouchedHomepage(fresh)).toBe(1);
    expect(untouchedHomepage(changed({ url: "kvist://newtab/", loading: false }))).toBe(1);
    expect(untouchedHomepage(init)).toBeNull();
  });

  test("ends with a visit, history either way, a second tab or unsent edits", () => {
    const edit = M.TabActivityChanged.make({ id: 1, busy: true, edited: true });

    for (const used of [
      changed({ url: "https://a/", loading: false, canGoBack: true }),
      changed({ canGoBack: true }),
      changed({ canGoForward: true }),
      run([open()], fresh).model,
      run([edit], fresh).model,
    ])
      expect(untouchedHomepage(used)).toBeNull();
  });

  test("may redirect during its first load, and counts as used when it moves later", () => {
    const at = (url: string, loading: boolean) =>
      M.TabChanged.make({ id: 1, state: { ...fresh.snapshots.get(1)!, url, loading } });

    const landed = run([at("https://a/", true), at("https://a/en", false)], fresh).model;

    expect(untouchedHomepage(landed)).toBe(1);
    expect(landed.used).toBe(false);
    const moved = run([at("https://a/other", false)], landed).model;

    expect(untouchedHomepage(moved)).toBeNull();
    expect(moved.used).toBe(true);
  });

  test("ends when the user types an address before the first page arrives", () => {
    const sent = run([M.TabSent.make({ id: 1 })], fresh).model;

    expect(untouchedHomepage(sent)).toBeNull();
    expect(sent.used).toBe(true);
  });

  test("is not a page the user opened at the same address", () => {
    expect(untouchedHomepage(run([open(fresh.homepage)], ready).model)).toBeNull();
  });

  test("stays remembered as used once another tab has been open", () => {
    const back = run([open("https://a/"), M.TabCloseRequested.make({ id: 2 })], fresh).model;

    expect(untouchedHomepage(back)).toBe(1);
    expect(back.used).toBe(true);
    expect(run([M.TabWindowClosed.make({})], back).model.used).toBe(false);
  });

  test("a saved address must match it, but for the slash Chromium gives a bare host", () => {
    const model = { ...fresh, homepage: "https://a/work" };

    expect(isHomepage(fresh, "kvist://newtab/")).toBe(true);
    expect(isHomepage(model, "https://a/work")).toBe(true);
    expect(isHomepage(model, "https://a/work/")).toBe(false);
    expect(isHomepage(model, "https://a/work?q=1")).toBe(false);
  });

  test("still counts while the page loads", () => {
    const loading = M.TabActivityChanged.make({ id: 1, busy: true, edited: false });

    expect(untouchedHomepage(run([loading], fresh).model)).toBe(1);
  });
});

describe("session restore", () => {
  const tabs = Array.from({ length: 50 }, (_, i) => readTab("https://example.org/" + i));

  const restore = (lazy: boolean) =>
    run([M.SessionTabsRestored.make({ tabs, activeIndex: 17, lazy })]);

  test("only the chosen view exists until activation", () => {
    const { model, cmds } = restore(true);
    expect(model.activeId).toBe(18);
    expect(model.dormant.size).toBe(49);
    expect(cmds.filter(Cmd.guards.CreateTabView)).toEqual([
      C.CreateTabView.make({ id: 18, url: tabs[17]!.url, restored: true }),
    ]);
    expect(strip(model).tabs.map((tab) => tab.url)).toEqual(tabs.map((tab) => tab.url));
    const handoff = run([M.TabCloseRequested.make({ id: 18 })], model);
    expect(handoff.model.activeId).toBe(19);
    expect(handoff.cmds.filter(Cmd.guards.CreateTabView)).toHaveLength(1);
    expect(restore(false).cmds.filter(Cmd.guards.CreateTabView)).toHaveLength(50);
  });

  test.each([true, false])("preserves browser URLs and selection with lazy=%s", (lazy) => {
    const url = "view-source:https://example.org/";
    const urls = ["https://a/", url, "blob:https://example.org/id", "chrome://settings/"];

    const { model, cmds } = run([
      M.SessionTabsRestored.make({ tabs: urls.map(readTab), activeIndex: 1, lazy }),
    ]);

    expect(strip(model).tabs.map((tab) => tab.url)).toEqual(urls);
    expect(model.activeId).toBe(2);
    expect(cmds).toContainEqual(C.CreateTabView.make({ id: 2, url, restored: true }));
    expect(cmds.filter(Cmd.guards.CreateTabView)).toHaveLength(lazy ? 1 : urls.length);
    expect(savedHistory(url, { entries: [{ url, title: "Source" }], index: 0 })).toBeNull();
  });

  test("replacing a competing Settings view keeps its tab and restores the previous history", () => {
    const url = "https://source.example/";
    const settings = "kvist://settings/";

    const history = savedHistory(url, {
      entries: [
        { url: settings, title: "Settings" },
        { url, title: "Previous", pageState: "YWJj" },
      ],
      index: 1,
    });

    const { model } = run([open(url), open(settings)], ready);
    const result = run([M.TabSettingsViewRejected.make({ id: 1, history })], model);

    expect(result.model.order).toEqual([1, 2]);
    expect(result.model.activeId).toBe(2);
    expect(result.model.closed).toEqual([]);
    expect(result.cmds).toEqual([
      C.DestroyTabView.make({ id: 1 }),
      C.CreateTabView.make({ id: 1, url, history: history!, restored: true }),
    ]);
  });

  test("reopening a tab by URL after a Settings conflict reports lost history", () => {
    const url = "https://source.example/";
    const { model } = run([open(url), open("kvist://settings/")], ready);
    const result = run([M.TabSettingsViewRejected.make({ id: 1, history: null })], model);

    expect(result.cmds).toEqual([
      C.DestroyTabView.make({ id: 1 }),
      C.CreateTabView.make({ id: 1, url, restored: true }),
    ]);
    expect(result.follow).toContainEqual(warn("reopened tab without its navigation history"));
  });

  test("the strip waits for the page to supply a fresh icon after restore", () => {
    const saved = { ...tabs[1]!, favicon: "https://icons.example/stale" };

    const { model } = run([
      M.SessionTabsRestored.make({ tabs: [tabs[0]!, saved], activeIndex: 0, lazy: true }),
    ]);

    expect(strip(model).tabs[1]).toMatchObject({ dormant: true, favicon: null });
    const awake = run([M.TabActivated.make({ id: 2 })], model).model;
    expect(strip(awake).tabs[1]?.favicon).toBeNull();

    const state = {
      ...awake.snapshots.get(2)!,
      loading: false,
      favicon: "https://icons.example/new",
    };

    const loaded = run([M.TabChanged.make({ id: 2, state })], awake).model;
    expect(strip(loaded).tabs[1]?.favicon).toBe(state.favicon);
  });

  test.each([true, false])(
    "takes the place of a tab without closing the window, lazy=%s",
    (lazy) => {
      const { model } = run([open()], ready);

      const { model: after, cmds } = run(
        [M.SessionTabsRestored.make({ tabs: tabs.slice(0, 3), activeIndex: 1, lazy, replace: 1 })],
        model,
      );

      expect(after.order).toEqual([2, 3, 4]);
      expect(after.activeId).toBe(3);
      expect(after.closed).toEqual([]);
      expect(cmds).toContainEqual(C.DestroyTabView.make({ id: 1 }));
      expect(cmds.some(Cmd.guards.CloseWindow)).toBe(false);
      expect(cmds.filter(Cmd.guards.CreateTabView)).toHaveLength(lazy ? 1 : 3);
    },
  );

  test("with nothing it can reopen, the open tab stays", () => {
    const { model } = run([open()], ready);

    const result = run(
      [
        M.SessionTabsRestored.make({
          tabs: [readTab("mailto:test")],
          activeIndex: 0,
          lazy: true,
          replace: 1,
        }),
      ],
      model,
    );

    expect(result.model).toBe(model);
    expect(result.follow).toEqual([warn("none of the saved tabs can be reopened")]);
  });

  test("no unsafe saved URL is opened", () => {
    const { model } = run([
      M.SessionTabsRestored.make({
        tabs: [
          readTab("mailto:test"),
          readTab("JaVaScRiPt:void(0)"),
          readTab("not a URL"),
          tabs[0]!,
        ],
        activeIndex: 0,
        lazy: true,
      }),
    ]);

    expect(model.order).toEqual([1]);
    expect(model.activeId).toBe(1);
    expect(model.snapshots.get(1)?.url).toBe(tabs[0]!.url);
  });

  test("repeated sleep and wake preserves the stack, order and closed stack", () => {
    let model = restore(true).model;
    const url = tabs[17]!.url;
    const history = savedHistory(url, { entries: [{ url, title: "page" }], index: 0 });

    for (let i = 0; i < 5; i++) {
      model = run(
        [
          M.TabChanged.make({ id: 18, state: { ...model.snapshots.get(18)!, loading: false } }),
          M.TabActivated.make({ id: 1 }),
          M.TabBackgrounded.make({ id: 18, at: i }),
          M.TabSleepPrepared.make({ attempt: { id: 18, period: i + 1, policy: null }, history }),
        ],
        model,
      ).model;
      expect(sessionTabs(model, () => null).tabs[17]?.history).toEqual(history);
      model = run([M.TabActivated.make({ id: 18 })], model).model;
      expect(model.order).toHaveLength(50);
      expect(model.closed).toEqual([]);
    }
  });
});

describe("reopening a closed tab", () => {
  const three = run([open("https://a/"), open("https://b/"), open("https://c/")], ready).model;
  const close = (id: number) => M.TabCloseRequested.make({ id });
  const reopen = M.TabReopenRequested.make({});
  const urls = (model: Model) => strip(model).tabs.map((tab) => tab.url);

  const navigated = (model: Model, id: number, url: string) => {
    const state = { ...model.snapshots.get(id)!, url };

    return M.TabChanged.make({ id, state });
  };

  test("puts the URL back where it was and makes it active", () => {
    const { model, cmds } = run([close(2), reopen], three);

    expect(urls(model)).toEqual(["https://a/", "https://b/", "https://c/"]);
    expect(model.activeId).toBe(4);
    expect(cmds).toContainEqual(C.CreateTabView.make({ id: 4, url: "https://b/" }));
    expect(model.closed).toEqual([]);
  });

  test("an index past the end of a shorter strip appends", () => {
    const { model } = run([close(3), M.TabDied.make({ id: 1 }), reopen], three);

    expect(urls(model)).toEqual(["https://b/", "https://c/"]);
  });

  test("the newest close comes back first", () => {
    const once = run([close(3), close(1), reopen], three).model;

    expect(urls(once)).toEqual(["https://a/", "https://b/"]);
    expect(urls(run([reopen], once).model)).toEqual(["https://a/", "https://b/", "https://c/"]);
  });

  test("only the newest closes are kept", () => {
    const many = Array.from({ length: CLOSED_TABS_KEPT + 2 }, (_, i) => `https://${i}/`);
    const opened = run([...many.map((url) => open(url)), open("https://last/")], ready).model;
    const { model } = run(opened.order.slice(0, many.length).map(close), opened);

    expect(model.closed).toHaveLength(CLOSED_TABS_KEPT);
    expect(model.closed[0]!.url).toBe("https://2/");
  });

  test("a tab that died or was discarded is not offered back", () => {
    const { model } = run([M.TabDied.make({ id: 1 }), M.TabDiscarded.make({ id: 2 })], three);

    expect(model.closed).toEqual([]);
  });

  test("a tab with no URL is not remembered", () => {
    const { model } = run([navigated(three, 2, ""), close(2)], three);

    expect(model.closed).toEqual([]);
  });

  test("with nothing to reopen it says so and does nothing else", () => {
    const { model, cmds, follow } = run([reopen], three);

    expect(model).toBe(three);
    expect(cmds).toEqual([]);
    expect(follow).toEqual([warn("no closed tab to reopen")]);
  });

  test("a URL the desktop owns still goes to the prompts", () => {
    const { model, cmds } = run([navigated(three, 2, "bankid:///?x"), close(2), reopen], three);

    expect(model.order).toEqual([1, 3]);
    expect(cmds).toContainEqual(
      C.RequestExternal.make({
        url: "bankid:///?x",
        scheme: "bankid",
        origin: null,
        selfInitiated: true,
        opener: null,
      }),
    );
  });
});

describe("HTML fullscreen", () => {
  const one = run([open("https://a/"), open("https://b/", true)], ready).model;
  const claim = (id: number) => M.TabFullscreenRequested.make({ id, entering: true });
  const leave = C.SetWindowFullscreen.make({ fullscreen: false });

  test("the active tab's claim enters window fullscreen, and its view grows to the window", () => {
    const claimed = run([claim(1)], one);

    expect(claimed.cmds).toEqual([C.SetWindowFullscreen.make({ fullscreen: true })]);
    expect(layout(claimed.model).bounds).toEqual(windowRect);
  });

  test("a fullscreen page is square; the content frame's rounding comes back after", () => {
    const claimed = run([claim(1)], one).model;

    expect(layout(one).radius).toBe(11);
    expect(layout(claimed).radius).toBe(0);
    expect(layout(run([M.TabActivated.make({ id: 2 })], claimed).model).radius).toBe(11);
  });

  test("a background tab's claim is refused and told to give its state up", () => {
    expect(run([claim(2)], one).cmds).toEqual([C.CancelTabFullscreen.make({ id: 2 })]);
  });

  test("a window already fullscreen just takes the window bounds", () => {
    const full = run([M.WindowFullscreenChanged.make({ fullscreen: true })], one).model;

    expect(run([claim(1)], full).cmds).toEqual([]);
  });

  test("leaving, however it happened, restores the content rect", () => {
    const claimed = run(
      [claim(1), M.WindowFullscreenChanged.make({ fullscreen: true })],
      one,
    ).model;

    const left = run([M.WindowFullscreenChanged.make({ fullscreen: false })], claimed).model;

    expect(left.fullscreenId).toBeNull();
    expect(layout(left).bounds).toEqual(content);
  });

  test("switching away or closing the fullscreen tab leaves fullscreen; Escape does too", () => {
    const claimed = run([claim(1)], one).model;

    expect(run([M.TabActivated.make({ id: 2 })], claimed).cmds).toContainEqual(leave);
    expect(run([M.TabCloseRequested.make({ id: 1 })], claimed).cmds).toContainEqual(leave);
    expect(run([M.FullscreenLeaveRequested.make({})], claimed).cmds).toEqual([leave]);
    expect(run([M.FullscreenLeaveRequested.make({})], one).cmds).toEqual([]);
  });
});
