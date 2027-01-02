import {
  type BaseWindow,
  clipboard,
  type WebContents,
  WebContentsView,
  type WebFrameMain,
} from "electron";
import { Effect, type Scope, Semaphore } from "effect";
import type { SavedHistory } from "./session-state";
import type { Rect, TabId } from "../shared/schema/browser";
import { count } from "./agent/perf";
import { TabFreeze } from "./tab-freeze";
import { agentMode, perfMode, agentPagePreferences, perfWithoutPagePreload } from "./agent/mode";
import { composeContextMenuCss } from "./context-menu";
import type { KeyInput, KeySource } from "./features/vim/vim.program";
import { type Cmd, type Layout, Msg } from "./features/tabs/tabs.program";
import type { UnloadAttempt } from "./features/tabs/lifecycle";
import { TabLayout } from "./tab-layout";
import type { PageSenders } from "./links";
import type { PageContents } from "./page-host";
import { isSettingsUrl, Tab } from "./tab";
import type { ViewStack } from "./view-stack";
import type { ZoomStoreAccess } from "./zoom";

/** What the tab views report to, and ask of, the rest of the window. */
export interface TabViewHooks {
  dispatch(msg: Msg): void;
  watch(id: TabId, contents: WebContents): Scope.Scope;
  canSleep(id: TabId, contents: WebContents): boolean;
  currentUnload(attempt: UnloadAttempt): boolean;
  key(input: KeyInput, source: KeySource): boolean;
  isBookmarked(url: string): boolean;
  connectPage(contents: WebContents, scope: Scope.Scope): PageSenders;
  navigated(page: PageContents, url: string, tab: TabId, load: number): void;
  titled(tab: TabId, load: number, title: string): void;
  /** The tab is closed or dead. */
  gone(tab: TabId): void;
  settingsOwner(except?: TabId): TabId | undefined;
  leftSettings(): void;
  inPageNavigation(page: PageContents, url: string): void;
  external(
    url: string,
    scheme: string,
    origin: string | null,
    selfInitiated: boolean,
    contents: PageContents | null,
  ): void;
}

export function settingsOwner(
  snapshots: ReadonlyMap<TabId, { readonly url: string }>,
  except?: TabId,
): TabId | undefined {
  for (const [id, tab] of snapshots) {
    if (id !== except && isSettingsUrl(tab.url)) return id;
  }

  return undefined;
}

/**
 * The window's page views: the Electron side of the tabs feature. It makes
 * and destroys views when told, applies the layout the model derives, and
 * turns each page's events into Msgs. It decides nothing about the
 * collection.
 */
export class TabViews {
  readonly #window: BaseWindow;
  readonly #stack: ViewStack;
  readonly #preload: string;
  readonly #zoom: ZoomStoreAccess;
  readonly #hooks: TabViewHooks;
  readonly #freezers = new Map<TabId, TabFreeze>();
  readonly #tabs = new Map<TabId, Tab>();
  readonly #checkingEdits = new Set<Tab>();
  readonly #timedSleep = Semaphore.makeUnsafe(1);
  /**
   * The views, kept beside the tabs. A page that dies takes its webContents
   * first; unparenting afterwards hangs the process, so a dead tab's view is
   * forgotten while still parented: a bounded, inert leak.
   */
  readonly #views = new Map<TabId, WebContentsView>();
  #menuCss = "";
  readonly #layout = new TabLayout();

  constructor(
    window: BaseWindow,
    stack: ViewStack,
    preload: string,
    zoom: ZoomStoreAccess,
    hooks: TabViewHooks,
  ) {
    this.#window = window;
    this.#stack = stack;
    this.#preload = preload;
    this.#zoom = zoom;
    this.#hooks = hooks;

    const reportFullscreen = (fullscreen: boolean) => () =>
      hooks.dispatch(Msg.cases.WindowFullscreenChanged.make({ fullscreen }));

    window.on("enter-full-screen", reportFullscreen(true));
    window.on("leave-full-screen", reportFullscreen(false));
    window.on("resize", () =>
      hooks.dispatch(Msg.cases.WindowResized.make({ rect: this.#windowRect() })),
    );
    hooks.dispatch(Msg.cases.WindowResized.make({ rect: this.#windowRect() }));
  }

  /** The context menu is themed like the chrome, from the same `themeCss`. */
  applyCss(themeCss: string): void {
    this.#menuCss = composeContextMenuCss(themeCss);
  }

  liveIds(): TabId[] {
    return [...this.#views.keys()];
  }

  tab(id: TabId | null): Tab | undefined {
    return id === null ? undefined : this.#tabs.get(id);
  }

  /** The tab's whole webContents, for agent tooling that needs more than `PageContents`. */
  webContentsOf(id: TabId): WebContents | undefined {
    return this.#views.get(id)?.webContents;
  }

  settingsFrame(): WebFrameMain | undefined {
    const owner = this.#hooks.settingsOwner();

    if (owner === undefined || !this.#tabs.get(owner)?.hasSettingsDocument) return undefined;
    const contents = this.webContentsOf(owner);

    return contents && !contents.isDestroyed() ? contents.mainFrame : undefined;
  }

  tabFor(contents: PageContents): Tab | undefined {
    return [...this.#tabs.values()].find((tab) => tab.contents === contents);
  }

  /** Every open page and its URL, for a change that must reach pages already open. */
  forEachTab(fn: (contents: PageContents, url: string) => void): void {
    for (const tab of this.#tabs.values()) fn(tab.contents, tab.snapshot().url);
  }

  /** Republishes every snapshot, e.g. after a bookmark change. */
  refresh(): void {
    for (const tab of this.#tabs.values()) this.#changed(tab);
  }

  closeEmptyDownloadTab(contents: WebContents): void {
    const tab = this.tabFor(contents);

    if (tab?.shouldDiscardAfterDownload)
      this.#hooks.dispatch(Msg.cases.TabDiscarded.make({ id: tab.id }));
  }

  /** A page reporting focus on or off something typable. */
  setEditable(contents: PageContents, editable: boolean): void {
    const tab = this.tabFor(contents);

    if (tab === undefined) return;
    tab.setEditable(editable);
    this.#hooks.dispatch(
      Msg.cases.TabEditableChanged.make({ id: tab.id, editable, focused: tab.isFocused() }),
    );
  }

  #canSleep(id: TabId, page: WebContents): boolean {
    return this.#tabs.get(id)?.hasPendingOpen === false && this.#hooks.canSleep(id, page);
  }

  setFrozen(id: TabId, frozen: boolean): void {
    const page = this.#views.get(id)?.webContents;
    const tab = this.#tabs.get(id);

    if (!tab || !page || page.isDestroyed()) return;

    const freezer = this.#freezers.get(id);
    void freezer?.set(frozen && !this.#checkingEdits.has(tab) && this.#canSleep(id, page));
  }

  #checkAndSleep(tab: Tab, page: WebContents, attempt: UnloadAttempt): Effect.Effect<boolean> {
    const id = tab.id;

    const eligible = () =>
      this.#tabs.get(id) === tab &&
      !page.isDestroyed() &&
      this.#hooks.currentUnload(attempt) &&
      this.#canSleep(id, page);

    return Effect.gen({ self: this }, function* () {
      const freezer = this.#freezers.get(id);

      // A frozen renderer cannot answer the edit check.
      if (freezer?.suspended) {
        const resumed = yield* Effect.tryPromise(async () => {
          await freezer.set(false);

          return !freezer.suspended;
        }).pipe(
          Effect.orElseSucceed(() => false),
          Effect.timeoutOrElse({ duration: "1 second", orElse: () => Effect.succeed(false) }),
        );

        if (!resumed || !eligible()) return false;
      }

      if (!(yield* tab.checkEdits()) || !eligible()) return false;
      const history = tab.captureHistory(tab.snapshot().url);

      if (!history) return false;
      this.#hooks.dispatch(Msg.cases.TabSleepPrepared.make({ attempt, history }));

      return true;
    });
  }

  prepareSleep(candidates: ReadonlyArray<UnloadAttempt>): Effect.Effect<boolean> {
    return Effect.gen({ self: this }, function* () {
      for (const attempt of candidates) {
        const { id } = attempt;
        const tab = this.#tabs.get(id);
        const page = this.#views.get(id)?.webContents;

        if (
          !tab ||
          !page ||
          page.isDestroyed() ||
          this.#checkingEdits.has(tab) ||
          !this.#hooks.currentUnload(attempt) ||
          !this.#canSleep(id, page)
        )
          continue;

        const slept = yield* Effect.acquireUseRelease(
          Effect.sync(() => {
            this.#checkingEdits.add(tab);
          }),
          () => this.#checkAndSleep(tab, page, attempt),
          () =>
            Effect.sync(() => {
              this.#checkingEdits.delete(tab);
            }),
        );

        if (slept) return true;
      }

      const attempt = candidates[0];

      if (attempt?.policy === null)
        this.#hooks.dispatch(Msg.cases.TabSleepPrepared.make({ attempt, history: null }));

      return false;
    });
  }

  prepareTimedSleep(
    idle: ReadonlyArray<UnloadAttempt>,
    pressure: ReadonlyArray<UnloadAttempt>,
  ): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const unloaded = yield* Effect.forEach(idle, (attempt) => this.prepareSleep([attempt]), {
        concurrency: "unbounded",
      });

      if (!unloaded.some(Boolean)) yield* this.prepareSleep(pressure);
    }).pipe(this.#timedSleep.withPermitsIfAvailable(1), Effect.asVoid);
  }

  capture(id: TabId, url: string): SavedHistory | null {
    return this.#tabs.get(id)?.captureHistory(url) ?? null;
  }

  create({ id, url, history, restored }: Extract<Cmd, { _tag: "CreateTabView" }>): void {
    count("tab.created");

    const view = new WebContentsView({
      webPreferences: perfWithoutPagePreload
        ? agentPagePreferences
        : { preload: this.#preload, ...agentPagePreferences },
    });

    const scope = this.#hooks.watch(id, view.webContents);

    const tab = new Tab(
      id,
      view,
      this.#callbacks(id, view, scope),
      this.#zoom,
      url,
      scope,
      restored,
    );

    this.#views.set(id, view);
    this.#tabs.set(id, tab);

    const thawed = (resumed: boolean) => {
      if (this.#views.get(id) !== view) return;
      this.#hooks.dispatch(
        resumed ? Msg.cases.TabThawed.make({ id }) : Msg.cases.TabThawFailed.make({ id }),
      );
    };

    this.#freezers.set(id, new TabFreeze(view.webContents, agentMode && !perfMode, thawed, scope));
    this.#stack.addPage(view);
    this.#layout.place(id, tab);

    if (history) tab.restore(history);
    else tab.navigate(url);
  }

  destroy(id: TabId): void {
    const tab = this.#tabs.get(id);
    const view = this.#views.get(id);

    if (tab === undefined || view === undefined) return;
    this.#stack.remove(view);
    tab.close();
    this.#forget(id);
  }

  focus(id: TabId): void {
    this.#tabs.get(id)?.focus();
  }

  syncZoom(id: TabId): void {
    this.#tabs.get(id)?.syncZoom();
  }

  hideContextMenu(id: TabId): void {
    this.#tabs.get(id)?.hideContextMenu();
  }

  cancelFullscreen(id: TabId): void {
    this.#tabs.get(id)?.cancelFullscreen();
  }

  /** A scheme the browser does not load itself, asked on behalf of `opener` (or nobody). */
  requestExternal(
    url: string,
    scheme: string,
    origin: string | null,
    selfInitiated: boolean,
    opener: TabId | null,
  ): void {
    this.#hooks.external(url, scheme, origin, selfInitiated, this.tab(opener)?.contents ?? null);
  }

  setWindowFullscreen(fullscreen: boolean): void {
    if (!this.#window.isDestroyed()) this.#window.setFullScreen(fullscreen);
  }

  isWindowFullscreen(): boolean {
    return !this.#window.isDestroyed() && this.#window.isFullScreen();
  }

  closeWindow(): void {
    if (!this.#window.isDestroyed()) this.#window.close();
  }

  reconcile(layout: Layout): void {
    this.#layout.reconcile(layout, this.#tabs);
  }

  #windowRect(): Rect {
    const { width, height } = this.#window.getContentBounds();

    return { x: 0, y: 0, width, height };
  }

  #changed(tab: Tab): void {
    this.#hooks.dispatch(Msg.cases.TabChanged.make({ id: tab.id, state: tab.snapshot() }));
  }

  #forget(id: TabId): void {
    this.#freezers.delete(id);
    this.#tabs.get(id)?.markDead();
    this.#tabs.delete(id);
    this.#views.delete(id);
    this.#hooks.gone(id);
  }

  #callbacks(id: TabId, view: WebContentsView, scope: Scope.Scope) {
    const hooks = this.#hooks;
    const tab = () => (this.#views.get(id) === view ? this.#tabs.get(id) : undefined);

    const settingsNavigation = (established: boolean) => {
      const current = tab();

      if (!current) return false;
      const owner = hooks.settingsOwner(id);

      if (owner === undefined) return true;

      if (established) {
        hooks.dispatch(Msg.cases.TabActivated.make({ id: owner }));

        return false;
      }

      current.suppressSettingsLeave();
      hooks.dispatch(Msg.cases.TabDiscarded.make({ id, activate: owner }));

      return false;
    };

    return {
      changed: () => {
        const current = tab();

        if (current !== undefined) this.#changed(current);
      },
      died: () => {
        if (this.#window.isDestroyed() || !tab()) return;
        this.#forget(id);
        hooks.dispatch(Msg.cases.TabDied.make({ id }));
      },
      sent: () => tab() && hooks.dispatch(Msg.cases.TabSent.make({ id })),
      openRequest: (url: string, background: boolean, origin: string | null) =>
        tab() &&
        hooks.dispatch(
          Msg.cases.TabOpenRequested.make({ url, after: id, background, origin, opener: id }),
        ),
      found: (result: Parameters<typeof Msg.cases.TabFindChanged.make>[0]["result"]) =>
        tab() && hooks.dispatch(Msg.cases.TabFindChanged.make({ id, result })),
      editable: (editable: boolean) =>
        tab() && hooks.dispatch(Msg.cases.TabEditableChanged.make({ id, editable, focused: true })),
      inPageNavigation: (page: PageContents, url: string) =>
        tab() && hooks.inPageNavigation(page, url),
      titled: (load: number, title: string) => tab() && hooks.titled(id, load, title),
      navigated: (page: PageContents, url: string, load: number) =>
        tab() && hooks.navigated(page, url, id, load),
      settingsNavigation,
      settingsViewRejected: (history: SavedHistory | null) =>
        tab() && hooks.dispatch(Msg.cases.TabSettingsViewRejected.make({ id, history })),
      leftSettings: () => hooks.leftSettings(),
      key: (input: KeyInput, source: KeySource) => hooks.key(input, source),
      copyText: (text: string) => void clipboard.writeText(text),
      menuCss: () => this.#menuCss,
      isBookmarked: (url: string) => hooks.isBookmarked(url),
      connect: () => hooks.connectPage(view.webContents, scope),
      fullscreenChange: (entering: boolean) =>
        tab() && hooks.dispatch(Msg.cases.TabFullscreenRequested.make({ id, entering })),
      externalRequest: (
        url: string,
        scheme: string,
        origin: string | null,
        selfInitiated: boolean,
      ) => tab() && hooks.external(url, scheme, origin, selfInitiated, tab()?.contents ?? null),
    };
  }
}
