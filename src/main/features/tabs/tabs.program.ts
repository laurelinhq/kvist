import { Data, Schema, Struct } from "effect";
import {
  FindResult,
  Rect,
  TabFields,
  TabId,
  type TabPatch,
  TabState,
} from "../../../shared/schema/browser";
import type { BrowserState } from "../../../shared/schema/browser";
import { SavedHistory, type SessionState, SessionTab } from "../../session-state";
import { DEFAULT_SETTINGS } from "../../../shared/config";
import { next, type Next } from "../../../shared/tea/program";
import { canRestoreTab, externalProtocolTarget, looksLikeHostPort } from "../../external";
import { TabTimers } from "../../../shared/schema/config";
import { currentUnload, due, eligible, membership, UnloadAttempt } from "./lifecycle";
import { type Msg as MessagesMsg, say, warn } from "../messages/messages.program";
import { type Msg as VimMsg, Msg as VimMsgs } from "../vim/vim.program";

/** A tab the user closed, kept so it can be reopened where it was. */
export interface ClosedTab {
  readonly url: string;
  readonly index: number;
}

export const CLOSED_TABS_KEPT = 25;

/** Where `tab.select` goes: a 1-based position, or the last tab. */
export const TabPosition = Schema.Union([Schema.Int, Schema.Literal("last")]);

export type TabPosition = typeof TabPosition.Type;

/**
 * The collection: which tabs exist, their order, which is active, and where
 * page content goes. Each page's own life (its webContents, error pages,
 * zoom) is the tab view's; what it reports lands here as Msgs.
 */
export interface Model {
  readonly order: ReadonlyArray<TabId>;
  readonly activeId: TabId | null;
  readonly nextId: number;
  readonly snapshots: ReadonlyMap<TabId, TabState>;
  readonly timers: TabTimers;
  readonly background: ReadonlyMap<TabId, { readonly since: number; readonly period: number }>;
  readonly nextBackgroundPeriod: number;
  readonly unloadPolicyRevision: number;
  readonly frozen: ReadonlySet<TabId>;
  readonly kept: ReadonlySet<TabId>;
  readonly busy: ReadonlySet<TabId>;
  /** Pages holding edits the user has not sent. */
  readonly edited: ReadonlySet<TabId>;
  readonly dormant: ReadonlyMap<TabId, SavedHistory | null>;
  /** Tabs opened on the homepage, with where its first load ended: it may redirect. */
  readonly homepages: ReadonlyMap<TabId, string | null>;
  /** Whether this window has shown more than one untouched homepage. */
  readonly used: boolean;
  readonly editable: ReadonlyMap<TabId, boolean>;
  readonly finds: ReadonlyMap<TabId, FindResult | null>;
  readonly contentRect: Rect;
  readonly contentRadius: number;
  readonly windowRect: Rect;
  readonly windowFullscreen: boolean;
  /** The tab whose own HTML fullscreen request is honored, if any. */
  readonly fullscreenId: TabId | null;
  readonly homepage: string;
  /** Hand the keyboard back to the page after a tab action. */
  readonly focusPage: boolean;
  /** Newest last. */
  readonly closed: ReadonlyArray<ClosedTab>;
}

const NOWHERE: Rect = { x: 0, y: 0, width: 0, height: 0 };

export const init: Model = {
  order: [],
  activeId: null,
  nextId: 1,
  snapshots: new Map(),
  timers: DEFAULT_SETTINGS.tabTimers,
  background: new Map(),
  nextBackgroundPeriod: 1,
  unloadPolicyRevision: 0,
  frozen: new Set(),
  kept: new Set(),
  busy: new Set(),
  edited: new Set(),
  dormant: new Map(),
  homepages: new Map(),
  used: false,
  editable: new Map(),
  finds: new Map(),
  contentRect: NOWHERE,
  contentRadius: 0,
  windowRect: NOWHERE,
  windowFullscreen: false,
  fullscreenId: null,
  homepage: DEFAULT_SETTINGS.homepage,
  focusPage: DEFAULT_SETTINGS.tabFocusPage,
  closed: [],
};

export const Msg = Schema.TaggedUnion({
  /**
   * A tab to open. `opener` and `origin` name the page that asked
   * (`window.open`, "open in new tab"); saved rows, `:tabnew` and the
   * homepage have neither.
   */
  TabOpenRequested: {
    url: Schema.UndefinedOr(Schema.String),
    after: Schema.UndefinedOr(TabId),
    background: Schema.Boolean,
    origin: Schema.NullOr(Schema.String),
    opener: Schema.NullOr(TabId),
  },
  SessionTabsRestored: {
    tabs: Schema.Array(SessionTab),
    activeIndex: Schema.Int,
    lazy: Schema.Boolean,
    /** A tab the restored ones take the place of. */
    replace: Schema.optionalKey(TabId),
  },
  TabWindowClosed: {},
  TabBackgrounded: { id: TabId, at: Schema.Finite },
  TabTimersChecked: { at: Schema.Finite, pressure: Schema.Boolean },
  TabThawed: { id: TabId },
  TabThawFailed: { id: TabId },
  TabActivityChanged: { id: TabId, busy: Schema.Boolean, edited: Schema.Boolean },
  TabKeepToggled: {},
  TabUnloadRequested: { position: Schema.NullOr(TabPosition) },
  TabSleepPrepared: { attempt: UnloadAttempt, history: Schema.NullOr(SavedHistory) },
  TabCloseRequested: { id: TabId },
  TabSettingsViewRejected: { id: TabId, history: Schema.NullOr(SavedHistory) },
  /** Closed for the user, not by them, so it is not offered for reopening. */
  TabDiscarded: { id: TabId, activate: Schema.optionalKey(TabId) },
  /** The page closed itself or its view is gone; there is nothing left to destroy. */
  TabDied: { id: TabId },
  TabReopenRequested: {},
  TabActivated: { id: TabId },
  TabStepped: { offset: Schema.Int },
  TabSelected: { position: TabPosition },
  TabChanged: { id: TabId, state: TabState },
  /** The user sent the tab somewhere else, perhaps before its first page arrived. */
  TabSent: { id: TabId },
  /** `focused`: whether the page holds the keyboard, so mode should follow it. */
  TabEditableChanged: { id: TabId, editable: Schema.Boolean, focused: Schema.Boolean },
  TabFindChanged: { id: TabId, result: Schema.NullOr(FindResult) },
  TabFullscreenRequested: { id: TabId, entering: Schema.Boolean },
  /** Escape while a page is fullscreen: what every other browser does. */
  FullscreenLeaveRequested: {},
  ContentRectMeasured: { rect: Rect, radius: Schema.Number },
  WindowResized: { rect: Rect },
  WindowFullscreenChanged: { fullscreen: Schema.Boolean },
  TabsConfigured: { homepage: Schema.String, focusPage: Schema.Boolean, timers: TabTimers },
});

export type Msg = typeof Msg.Type;

export const Cmd = Schema.TaggedUnion({
  CreateTabView: {
    id: TabId,
    url: Schema.String,
    history: Schema.optionalKey(SavedHistory),
    restored: Schema.optionalKey(Schema.Literal(true)),
  },
  StampBackground: { id: TabId },
  SetFrozen: { id: TabId, frozen: Schema.Boolean },
  CaptureTab: { candidates: Schema.Array(UnloadAttempt) },
  CaptureTimedTabs: { idle: Schema.Array(UnloadAttempt), pressure: Schema.Array(UnloadAttempt) },
  DestroyTabView: { id: TabId },
  FocusTab: { id: TabId },
  /** Re-read the zoom the session applied while the tab was hidden. */
  SyncTabZoom: { id: TabId },
  HideTabContextMenu: { id: TabId },
  /** Tell a refused fullscreen claim to give up the state it holds. */
  CancelTabFullscreen: { id: TabId },
  SetWindowFullscreen: { fullscreen: Schema.Boolean },
  CloseWindow: {},
  /** A scheme the browser does not load itself; whether it reaches the OS is the prompts' call. */
  RequestExternal: {
    url: Schema.String,
    scheme: Schema.String,
    origin: Schema.NullOr(Schema.String),
    selfInitiated: Schema.Boolean,
    opener: Schema.NullOr(TabId),
  },
});

export type Cmd = typeof Cmd.Type;

type Result = Next<Model, Msg | MessagesMsg | VimMsg, Cmd>;

const C = Cmd.cases;

function without<K, V>(map: ReadonlyMap<K, V>, key: K): Map<K, V> {
  const copy = new Map(map);

  copy.delete(key);

  return copy;
}

function restoreView(id: TabId, url: string, history: SavedHistory | null | undefined): Cmd {
  return C.CreateTabView.make(
    history ? { id, url, history, restored: true } : { id, url, restored: true },
  );
}

function activate(model: Model, id: TabId): Result {
  if (!model.snapshots.has(id)) return next(model);
  const cmds: Cmd[] = [];

  if (model.activeId !== null && model.activeId !== id) {
    cmds.push(
      C.HideTabContextMenu.make({ id: model.activeId }),
      C.StampBackground.make({ id: model.activeId }),
    );
  }

  if (model.fullscreenId !== null && model.fullscreenId !== id) {
    cmds.push(C.SetWindowFullscreen.make({ fullscreen: false }));
  }

  if (model.dormant.has(id)) {
    const history = model.dormant.get(id);
    const snapshot = model.snapshots.get(id)!;
    cmds.push(restoreView(id, snapshot.url, history));
    model = {
      ...model,
      dormant: without(model.dormant, id),
      snapshots: new Map(model.snapshots).set(id, { ...snapshot, loading: true }),
    };
  }

  if (model.frozen.has(id)) cmds.push(C.SetFrozen.make({ id, frozen: false }));
  cmds.push(C.SyncTabZoom.make({ id }));
  const msgs: Array<Msg | MessagesMsg | VimMsg> = [];

  if (model.activeId !== id) msgs.push(VimMsgs.cases.HintsEnded.make({}));

  if (model.focusPage) {
    cmds.push(C.FocusTab.make({ id }));
    msgs.push(VimMsgs.cases.EditableChanged.make({ editable: model.editable.get(id) ?? false }));
  }

  return next(
    {
      ...model,
      activeId: id,
      background: without(model.background, id),
    },
    cmds,
    msgs,
  );
}

/** A tab leaves the collection; the active one hands over to its neighbour. */
function forget(model: Model, id: TabId, cmds: ReadonlyArray<Cmd>, target?: TabId): Result {
  const index = model.order.indexOf(id);

  if (index === -1) return next(model, cmds);
  const order = model.order.filter((candidate) => candidate !== id);

  const rest: Model = {
    ...model,
    order,
    snapshots: without(model.snapshots, id),
    dormant: without(model.dormant, id),
    homepages: without(model.homepages, id),
    busy: membership(model.busy, id, false),
    edited: membership(model.edited, id, false),
    kept: membership(model.kept, id, false),
    frozen: membership(model.frozen, id, false),
    background: without(model.background, id),
    editable: without(model.editable, id),
    finds: without(model.finds, id),
    activeId: model.activeId === id ? null : model.activeId,
  };

  if (order.length === 0) return next(rest, [...cmds, C.CloseWindow.make({})]);

  // A duplicate must hand off directly to its owner, without waking an unrelated neighbour.
  const owner = target !== undefined && rest.snapshots.has(target) ? target : undefined;

  if (owner === undefined && model.activeId !== id) return next(rest, cmds);
  const handover = activate(rest, owner ?? order[Math.min(index, order.length - 1)]!);

  return next(handover.model, [...cmds, ...handover.cmds], handover.msgs);
}

function remember(model: Model, id: TabId): Model {
  const url = model.snapshots.get(id)?.url ?? "";

  if (url === "") return model;
  const entry: ClosedTab = { url, index: model.order.indexOf(id) };

  return { ...model, closed: [...model.closed, entry].slice(-CLOSED_TABS_KEPT) };
}

function close(model: Model, id: TabId, reopenable: boolean, target?: TabId): Result {
  if (!model.snapshots.has(id)) return next(model);
  const leaving = model.fullscreenId === id;
  const remembered = reopenable ? remember(model, id) : model;
  const closed = leaving ? { ...remembered, fullscreenId: null } : remembered;

  return forget(
    closed,
    id,
    [
      ...(leaving ? [C.SetWindowFullscreen.make({ fullscreen: false })] : []),
      C.DestroyTabView.make({ id }),
    ],
    target,
  );
}

/** `at` places the tab at that index in the strip, and wins over `msg.after`. */
function open(model: Model, msg: Extract<Msg, { _tag: "TabOpenRequested" }>, at?: number): Result {
  const url = msg.url ?? model.homepage;
  const scheme = externalProtocolTarget(url);
  const selfInitiated = msg.opener === null;

  // A typed `localhost:3000` parses as a scheme; it is a host and port.
  if (scheme !== null && !(selfInitiated && looksLikeHostPort(url))) {
    return next(model, [
      C.RequestExternal.make({
        url,
        scheme,
        origin: msg.origin,
        selfInitiated,
        opener: msg.opener,
      }),
    ]);
  }

  const id = model.nextId;
  const afterIndex = msg.after === undefined ? -1 : model.order.indexOf(msg.after);
  const index = at ?? (afterIndex === -1 ? model.order.length : afterIndex + 1);
  const order = [...model.order.slice(0, index), id, ...model.order.slice(index)];

  const placeholder: TabState = {
    id,
    title: url,
    url,
    favicon: null,
    loading: true,
    canGoBack: false,
    canGoForward: false,
    zoomLevel: 0,
    bookmarked: false,
  };

  const opened: Model = {
    ...model,
    order,
    nextId: id + 1,
    snapshots: new Map(model.snapshots).set(id, placeholder),
    homepages: msg.url === undefined ? new Map(model.homepages).set(id, null) : model.homepages,
  };

  const create = C.CreateTabView.make({ id, url });

  if (msg.background) return next(opened, [create, C.StampBackground.make({ id })]);
  const activated = activate(opened, id);

  return next(activated.model, [create, ...activated.cmds], activated.msgs);
}

function restore(model: Model, msg: Extract<Msg, { _tag: "SessionTabsRestored" }>): Result {
  const snapshots = new Map(model.snapshots);
  const dormant = new Map(model.dormant);
  const order = [...model.order];
  const cmds: Cmd[] = [];
  let nextId = model.nextId;
  let active: TabId | undefined;

  for (const [index, tab] of msg.tabs.entries()) {
    if (!canRestoreTab(tab.url)) continue;
    const id = nextId++;
    order.push(id);

    if (index === msg.activeIndex) active = id;
    const { url, title, history } = tab;
    snapshots.set(id, {
      id,
      url,
      title,
      // A saved icon URL can contact its host before the page loads.
      favicon: null,
      loading: !msg.lazy,
      canGoBack: false,
      canGoForward: false,
      zoomLevel: 0,
      bookmarked: false,
    });

    if (msg.lazy) dormant.set(id, history);
    else cmds.push(restoreView(id, url, history));
  }

  const selected = active ?? order[model.order.length];

  if (selected === undefined) {
    if (model.order.length > 0)
      return next(model, [], [warn("none of the saved tabs can be reopened")]);

    return next(
      model,
      [],
      [
        Msg.cases.TabOpenRequested.make({
          url: undefined,
          after: undefined,
          background: false,
          origin: null,
          opener: null,
        }),
      ],
    );
  }

  if (!msg.lazy)
    for (const id of order.slice(model.order.length))
      if (id !== selected) cmds.push(C.StampBackground.make({ id }));
  const shown = activate({ ...model, order, nextId, snapshots, dormant }, selected);

  // Closed last: with a restored tab in its place, the window never runs out of tabs.
  const result =
    msg.replace === undefined ? next(shown.model) : close(shown.model, msg.replace, false);

  return next(
    result.model,
    [...cmds, ...shown.cmds, ...result.cmds],
    [...shown.msgs, ...result.msgs],
  );
}

function fullscreen(model: Model, id: TabId, entering: boolean): Result {
  if (!entering) {
    return next(
      model,
      model.fullscreenId === id ? [C.SetWindowFullscreen.make({ fullscreen: false })] : [],
    );
  }

  if (model.fullscreenId === id) return next(model);

  // Only the active tab may take the screen, and only one at a time.
  if (model.fullscreenId !== null || id !== model.activeId) {
    return next(model, [C.CancelTabFullscreen.make({ id })]);
  }

  const claimed = { ...model, fullscreenId: id };

  return next(
    claimed,
    model.windowFullscreen ? [] : [C.SetWindowFullscreen.make({ fullscreen: true })],
  );
}

function unload(model: Model, position: TabPosition | null): Result {
  const ids =
    position === null
      ? model.order
      : [model.order[position === "last" ? model.order.length - 1 : position - 1]];

  const cmds = ids.flatMap((id) => {
    if (id === undefined || !eligible(model, id)) return [];
    const period = model.background.get(id)?.period;

    return period === undefined
      ? []
      : [C.CaptureTab.make({ candidates: [{ id, period, policy: null }] })];
  });

  return cmds.length > 0
    ? next(model, cmds)
    : next(model, [], [warn("no eligible background tab to unload")]);
}

function sleep(model: Model, attempt: UnloadAttempt, history: SavedHistory | null): Result {
  const { id, policy } = attempt;

  if (!currentUnload(model, attempt) || !eligible(model, id) || !history)
    return next(model, [], policy === null ? [warn("could not safely unload tab")] : []);

  return next(
    {
      ...model,
      dormant: new Map(model.dormant).set(id, history),
      frozen: membership(model.frozen, id, false),
      background: without(model.background, id),
      editable: without(model.editable, id),
      finds: without(model.finds, id),
    },
    [C.DestroyTabView.make({ id })],
  );
}

function replaceSettingsView(model: Model, id: TabId, history: SavedHistory | null): Result {
  const snapshot = model.snapshots.get(id);

  if (!snapshot || model.dormant.has(id)) return next(model);
  const leavingFullscreen = model.fullscreenId === id;

  const updated = {
    ...model,
    fullscreenId: leavingFullscreen ? null : model.fullscreenId,
    snapshots: new Map(model.snapshots).set(id, { ...snapshot, loading: true }),
    busy: membership(model.busy, id, false),
    edited: membership(model.edited, id, false),
    frozen: membership(model.frozen, id, false),
    editable: without(model.editable, id),
    finds: without(model.finds, id),
  };

  const cmds = [
    ...(leavingFullscreen ? [C.SetWindowFullscreen.make({ fullscreen: false })] : []),
    C.DestroyTabView.make({ id }),
    restoreView(id, snapshot.url, history),
  ];

  const loss = history === null ? [warn("reopened tab without its navigation history")] : [];

  if (model.activeId !== id) return next(updated, cmds, loss);
  const focused = activate(updated, id);

  return next(focused.model, [...cmds, ...focused.cmds], [...focused.msgs, ...loss]);
}

export function update(msg: Msg, model: Model): Result {
  const result = handle(msg, model);
  const after = result.model;

  if (after.used || after.order.length === 0 || onlyHomepage(after) !== null) return result;

  return { ...result, model: { ...after, used: true } };
}

function handle(msg: Msg, model: Model): Result {
  return Msg.match(msg, {
    SessionTabsRestored: (request) => restore(model, request),
    TabWindowClosed: () => next({ ...init, nextId: model.nextId }),
    TabBackgrounded: ({ id, at }) =>
      id === model.activeId || !model.snapshots.has(id) || model.dormant.has(id)
        ? next(model)
        : next({
            ...model,
            background: new Map(model.background).set(id, {
              since: at,
              period: model.nextBackgroundPeriod,
            }),
            nextBackgroundPeriod: model.nextBackgroundPeriod + 1,
          }),
    TabTimersChecked: ({ at, pressure }) => {
      const { unload, freeze, candidates } = due(model, at, pressure);

      const attempt = (id: TabId): UnloadAttempt => ({
        id,
        period: model.background.get(id)!.period,
        policy: model.unloadPolicyRevision,
      });

      const cmds: Cmd[] = [];

      if (unload.size > 0 || candidates.length > 0)
        cmds.push(
          C.CaptureTimedTabs.make({
            idle: Array.from(unload, attempt),
            pressure: candidates.map(attempt),
          }),
        );

      if (freeze.size === 0) return next(model, cmds);

      for (const id of freeze) cmds.push(C.SetFrozen.make({ id, frozen: true }));

      return next({ ...model, frozen: new Set([...model.frozen, ...freeze]) }, cmds);
    },
    TabThawed: ({ id }) => next({ ...model, frozen: membership(model.frozen, id, false) }),
    TabThawFailed: ({ id }) =>
      next(
        model,
        [],
        id === model.activeId && model.frozen.has(id)
          ? [warn("could not resume tab; select it again to retry")]
          : [],
      ),
    TabActivityChanged: (activity) => {
      const { id } = activity;

      if (!model.snapshots.has(id) || model.dormant.has(id)) return next(model);
      const busy = membership(model.busy, id, activity.busy);
      const edited = membership(model.edited, id, activity.edited);
      const same = busy === model.busy && edited === model.edited;

      return next(
        same ? model : { ...model, busy, edited },
        activity.busy && model.frozen.has(id) ? [C.SetFrozen.make({ id, frozen: false })] : [],
      );
    },
    TabKeepToggled: () => {
      const id = model.activeId;

      if (id === null) return next(model);
      const keep = !model.kept.has(id);

      return next(
        { ...model, kept: membership(model.kept, id, keep) },
        [],
        [say(keep ? "keeping tab loaded" : "tab can unload again")],
      );
    },
    TabUnloadRequested: ({ position }) => unload(model, position),
    TabSleepPrepared: ({ attempt, history }) => sleep(model, attempt, history),
    TabOpenRequested: (request) => open(model, request),
    TabCloseRequested: ({ id }) => close(model, id, true),
    TabDiscarded: ({ id, activate }) => close(model, id, false, activate),
    TabSettingsViewRejected: ({ id, history }) => replaceSettingsView(model, id, history),
    TabReopenRequested: () => {
      const last = model.closed.at(-1);

      if (last === undefined) return next(model, [], [warn("no closed tab to reopen")]);
      const popped = { ...model, closed: model.closed.slice(0, -1) };

      const request = Msg.cases.TabOpenRequested.make({
        url: last.url,
        after: undefined,
        background: false,
        origin: null,
        opener: null,
      });

      return open(popped, request, Math.min(last.index, popped.order.length));
    },
    TabDied: ({ id }) => (model.dormant.has(id) ? next(model) : forget(model, id, [])),
    TabActivated: ({ id }) => activate(model, id),
    TabStepped: ({ offset }) => {
      if (model.activeId === null || model.order.length < 2) return next(model);
      const index = model.order.indexOf(model.activeId);
      const length = model.order.length;

      return activate(model, model.order[(index + offset + length) % length]!);
    },
    TabSelected: ({ position }) => {
      const id = model.order[position === "last" ? model.order.length - 1 : position - 1];

      return id === undefined ? next(model) : activate(model, id);
    },
    TabChanged: ({ id, state }) =>
      model.snapshots.has(id) && !model.dormant.has(id)
        ? next({
            ...model,
            snapshots: new Map(model.snapshots).set(id, state),
            homepages:
              model.homepages.get(id) === null && !state.loading
                ? new Map(model.homepages).set(id, state.url)
                : model.homepages,
          })
        : next(model),
    TabSent: ({ id }) =>
      next(model.homepages.has(id) ? { ...model, homepages: without(model.homepages, id) } : model),
    TabEditableChanged: ({ id, editable, focused }) => {
      if (!model.snapshots.has(id) || model.dormant.has(id)) return next(model);
      const updated = { ...model, editable: new Map(model.editable).set(id, editable) };

      // A background tab losing focus to the chrome must not drag mode with it.
      return id === model.activeId && focused
        ? next(updated, [], [VimMsgs.cases.EditableChanged.make({ editable })])
        : next(updated);
    },
    TabFindChanged: ({ id, result }) =>
      model.snapshots.has(id) && !model.dormant.has(id)
        ? next({ ...model, finds: new Map(model.finds).set(id, result) })
        : next(model),
    TabFullscreenRequested: ({ id, entering }) => fullscreen(model, id, entering),
    FullscreenLeaveRequested: () =>
      next(
        model,
        model.fullscreenId === null ? [] : [C.SetWindowFullscreen.make({ fullscreen: false })],
      ),
    ContentRectMeasured: ({ rect, radius }) =>
      next({ ...model, contentRect: rect, contentRadius: radius }),
    WindowResized: ({ rect }) => next({ ...model, windowRect: rect }),
    // However fullscreen ended (the page, Escape, the window manager), this is where it resets.
    WindowFullscreenChanged: ({ fullscreen: on }) =>
      next({ ...model, windowFullscreen: on, fullscreenId: on ? model.fullscreenId : null }),
    TabsConfigured: ({ homepage, focusPage, timers }) => {
      const policyChanged =
        timers.unloadAfter !== model.timers.unloadAfter ||
        timers.pressure !== model.timers.pressure;

      const updated = {
        ...model,
        homepage,
        focusPage,
        timers,
        unloadPolicyRevision: model.unloadPolicyRevision + (policyChanged ? 1 : 0),
      };

      if (timers.freezeAfter !== null) return next(updated);

      return next(
        updated,
        Array.from(model.frozen, (id) => C.SetFrozen.make({ id, frozen: false })),
      );
    },
  });
}

/** Where page content goes: one visible tab, at the content rect or the whole window. */
export interface Layout {
  readonly visible: TabId | null;
  readonly bounds: Rect;
  /** Corner rounding; a fullscreen page fills the window edge to edge, square. */
  readonly radius: number;
}

export function layout(model: Model): Layout {
  const fullscreen = model.fullscreenId !== null && model.fullscreenId === model.activeId;

  return {
    visible: model.activeId,
    bounds: fullscreen
      ? { x: 0, y: 0, width: model.windowRect.width, height: model.windowRect.height }
      : model.contentRect,
    radius: fullscreen ? 0 : model.contentRadius,
  };
}

function stripTab(model: Model, id: TabId): TabState {
  const snapshot = model.snapshots.get(id)!;

  return model.dormant.has(id) ? { ...snapshot, dormant: true, loading: false } : snapshot;
}

export const strip = (model: Model): BrowserState => ({
  tabs: model.order.map((id) => stripTab(model, id)),
  activeId: model.activeId,
});

const Patch = Data.taggedEnum<TabPatch>();
const fieldNames = Struct.keys(TabFields.fields);

export function tabPatches(before: Model, after: Model): ReadonlyArray<TabPatch> {
  const structural = before.order !== after.order;
  const changed = before.snapshots !== after.snapshots || before.dormant !== after.dormant;

  if (!structural && !changed && before.activeId === after.activeId) return [];

  const patches: TabPatch[] = [];

  // Surviving tabs never move relative to one another. Reopening assigns a fresh id.
  if (structural) {
    for (const id of before.order) {
      if (!after.snapshots.has(id)) patches.push(Patch.TabRemoved({ id }));
    }

    after.order.forEach((id, index) => {
      if (!before.snapshots.has(id))
        patches.push(Patch.TabAdded({ index, tab: stripTab(after, id) }));
    });
  }

  if (changed) {
    for (const id of after.order) {
      const prior = before.snapshots.get(id);

      if (
        !prior ||
        (prior === after.snapshots.get(id) && before.dormant.has(id) === after.dormant.has(id))
      )
        continue;

      const previous = stripTab(before, id);
      const current = stripTab(after, id);
      const keys = fieldNames.filter((key) => previous[key] !== current[key]);

      if (keys.length === 0) continue;
      const fields = Struct.pick(current, keys);

      patches.push(
        Patch.TabChanged({
          id,
          fields: previous.dormant && !current.dormant ? { ...fields, dormant: false } : fields,
        }),
      );
    }
  }

  if (before.activeId !== after.activeId)
    patches.push(Patch.ActiveChanged({ activeId: after.activeId }));

  return patches;
}

export const activeFind = (model: Model): FindResult | null =>
  model.activeId === null ? null : (model.finds.get(model.activeId) ?? null);

function canonical(url: string): string {
  const parsed = URL.parse(url);

  if (parsed === null) return url;
  // Node leaves the path of `kvist://newtab` empty, where Chromium reports a slash.
  parsed.pathname ||= "/";

  return parsed.href;
}

export const isHomepage = (model: Model, url: string): boolean =>
  canonical(url) === canonical(model.homepage);

/** The only tab, while it has gone nowhere but the homepage it was opened on. */
function onlyHomepage(model: Model): TabId | null {
  const [id, ...others] = model.order;
  const landed = id === undefined ? undefined : model.homepages.get(id);

  if (id === undefined || landed === undefined || others.length > 0) return null;
  const { url, canGoBack, canGoForward } = model.snapshots.get(id)!;

  return !canGoBack && !canGoForward && (landed === null || landed === url) ? id : null;
}

/** The homepage, while it is the only tab and nobody has used it. */
export function untouchedHomepage(model: Model): TabId | null {
  const id = onlyHomepage(model);

  return id !== null && model.edited.has(id) ? null : id;
}

/**
 * What a relaunch restores. Without `capture`, only addresses and titles:
 * reading the history of every page is too slow to repeat while running.
 */
export function sessionTabs(
  model: Model,
  capture?: (id: TabId, url: string) => SavedHistory | null,
): Pick<SessionState, "tabs" | "activeIndex"> {
  // A page that never got an address has nothing to restore, and the save would reject it.
  const saveable = (id: TabId) => model.snapshots.get(id)!.url !== "";

  const tabs = model.order.filter(saveable).map((id): SessionTab => {
    const { url, title, favicon } = model.snapshots.get(id)!;

    if (capture === undefined) return { url, title, favicon: null, history: null };
    const history = model.dormant.has(id) ? model.dormant.get(id)! : capture(id, url);

    return { url, title, favicon, history };
  });

  const active = model.activeId === null ? 0 : model.order.indexOf(model.activeId);
  const before = model.order.slice(0, active).filter(saveable).length;

  return { tabs, activeIndex: Math.max(0, Math.min(before, tabs.length - 1)) };
}
