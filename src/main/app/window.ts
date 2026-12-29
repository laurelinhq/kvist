import { join } from "node:path";
import { app, BrowserWindow, MessageChannelMain, shell, type WebContents } from "electron";
import type { UserConfig } from "../../shared/config";
import { Adblock } from "../adblock";
import {
  type BookmarkAccess,
  createActions,
  type DownloadsAccess,
  type TabsAccess,
} from "../actions";
import { Msg as LibraryMsg } from "../features/library/library.program";
import { systemClipboard } from "../clipboard";
import { omniboxSuggestions } from "../omnibox";
import { bookmarkRows } from "../bookmark-rows";
import { BookmarksRepo } from "../services/bookmarks-repo";
import { SessionRepo, type SessionState } from "../services/session-repo";
import type { WindowControl } from "../../shared/schema/browser";
import { type CommandName, completeCommand, createCommands, keyMode, modeAfter } from "../commands";
import { Msg as DownloadsMsg } from "../features/downloads/downloads.program";
import { project, projectThrottled } from "./store";
import { say, warn } from "../features/messages/messages.program";
import type { Messenger } from "../messenger";
import { interceptKeys } from "../keys";
import {
  head as promptHead,
  Msg as PromptsMsg,
  sessionRestorePending,
} from "../features/prompts/prompts.program";
import { PromptsGate } from "../services/prompts-gate";
import { LegacyWindow, type WindowHooks } from "../services/legacy-window";
import { settingsOwner, TabViews } from "../tab-views";
import { DEFAULT_CONFIG } from "../../shared/config";
import { themeCss } from "../../shared/theme-css";
import { Msg as CompletionMsg } from "../features/completion/completion.program";
import {
  activeFind,
  layout,
  Msg as TabsMsg,
  sessionTabs,
  strip,
} from "../features/tabs/tabs.program";
import type { PageSenders } from "../links";
import { isSettingsUrl } from "../tab";
import { placeCompletion } from "../completion-bounds";
import { ViewStack } from "../view-stack";
import {
  type KeyInput,
  type KeySource,
  type Msg as VimMsg,
  Msg as VimMsgs,
  resolveKey,
} from "../features/vim/vim.program";
import { UserStyles } from "../user-styles";
import type { ZoomStoreAccess } from "../zoom";
import { Effect, Exit, Scope, Stream } from "effect";
import { TabActivity } from "../services/tab-activity";
import { monitor } from "../features/tabs/tabs.effects";
import { currentUnload, eligible } from "../features/tabs/lifecycle";
import type { Fiber } from "effect";
import { RpcServer } from "effect/rpc";
import { ChromeEvent, ChromeIntent, ChromeRpcs } from "../../shared/rpc/chrome";
import { PageIntent } from "../../shared/rpc/page";
import { chromeLink } from "../links";
import { watchPage } from "../services/page-bridge";
import { Msg as ConfigMsg } from "../features/config/config.program";
import { Msg as PaletteMsg } from "../features/palette/palette.program";
import { Msg as WindowMsg, trafficLights } from "../features/window/window.program";
import { acceptOmnibox } from "../../shared/omnibox-action";
import { resolveUrl } from "../../shared/url";
import { isPalette, paletteSize, urlFocusOpensPalette } from "../../shared/layout";
import { serve } from "../services/surface";
import { Msg as SetupMsg } from "../features/setup/setup.program";
import { Msg as SettingsMsg } from "../features/settings/settings.program";
import { activeSetupChoices } from "../setup-files";

import { agentMode } from "../agent/mode";
import { mark, timedEffect } from "../agent/perf";
import { ChromeRecovery } from "./chrome-recovery";
import { logError } from "../platform";
import { ChildViews } from "./child-views";
import { loadDocument } from "./documents";
import { mainStore, runtime, useSync } from "./runtime";
import { nextTurn } from "../../shared/tea/store";

export const library = (msg: LibraryMsg): void => mainStore().dispatch(msg);

/** Bookmarks as the commands use them: the toggle decides in the store. */
const bookmarks: BookmarkAccess = {
  toggle: (url, title) => library(LibraryMsg.cases.BookmarkToggled.make({ url, title })),
};

/** Per-origin zoom: read from the model on every navigation, saved by a Cmd. */
const zoom: ZoomStoreAccess = {
  get: (origin) => mainStore().get().library.zoom.get(origin) ?? 0,
  set: (origin, level) => library(LibraryMsg.cases.ZoomChanged.make({ origin, level })),
};

const preload = join(import.meta.dirname, "../preload/index.cjs");
const pagePreload = join(import.meta.dirname, "../preload/page.cjs");
const iconPath = join(app.getAppPath(), "images/icon.png");

/** The echo area, as the imperative code that has not moved onto the store calls it. */
const messages: Messenger = {
  say: (text) => mainStore().dispatch(say(text)),
  warn: (text) => mainStore().dispatch(warn(text)),
};

/** The download rows live in the store; these are the verbs the commands use. */
const downloads: DownloadsAccess = {
  clear: () => mainStore().dispatch(DownloadsMsg.cases.DownloadsCleared.make({})),
  cancelNth: (n) => mainStore().dispatch(DownloadsMsg.cases.DownloadCancelNthRequested.make({ n })),
};

/** Answers whatever prompt is up, for the `y`/`n` keybinds. */
const prompts = {
  answerHead: (allow: boolean) =>
    mainStore().dispatch(PromptsMsg.cases.HeadAnswered.make({ allow })),
};

/**
 * The user's stylesheets, session-scoped: a style belongs to no window,
 * and every tab gets the same answer for a URL. Filled from the watched
 * directory at startup and on change (KVI-22), and applied on every
 * navigation.
 */
export const userStyles = new UserStyles();

/**
 * Every open window's tabs, so a styles-directory change reaches pages
 * already open, not just their next navigation. Separate from `windows`:
 * that feeds the chrome and each tab's next navigation; this restyles what
 * is on screen now.
 */
export const tabManagers = new Set<TabViews>();

/** The saved session, or null for a first launch: missing and malformed rows read the same. */
export const loadSession = (): SessionState | null => useSync(SessionRepo, (repo) => repo.load);

/** The config in force; startup has applied one before any window opens. */
const currentConfig = (): UserConfig => mainStore().get().config.current ?? DEFAULT_CONFIG;

export function createWindow(saved: SessionState | null): void {
  const win = new BrowserWindow({
    width: saved?.width ?? 1280,
    height: saved?.height ?? 800,
    x: saved?.x ?? undefined,
    y: saved?.y ?? undefined,
    // macOS keeps its frame for the native traffic lights, hidden until the
    // chrome makes room for them. Elsewhere the chrome draws its own buttons.
    ...(process.platform === "darwin" ? { titleBarStyle: "hidden" as const } : { frame: false }),
    // The default theme's --kv-color-bg, shown until the chrome reports what it painted.
    backgroundColor: "#191724",
    icon: iconPath,
    // An agent's copy must not take focus from the app someone is typing in.
    show: !agentMode,
    webPreferences: { preload },
  });

  mark("window-created");

  if (agentMode) win.showInactive();

  const { events: chromeEvents, send: chrome } = chromeLink();

  if (process.platform === "darwin") win.setWindowButtonVisibility(false);

  const views = new ViewStack(win.contentView);

  const activity = runtime.runSync(Effect.service(TabActivity));
  const adblock = runtime.runSync(Effect.service(Adblock));
  const windowScope = Scope.makeUnsafe();

  const recovery = new ChromeRecovery();

  const dismissPalette = (handBack: boolean): void =>
    mainStore().dispatch(PaletteMsg.cases.PaletteDismissed.make({ handBack }));

  const paletteViewLost = () => dismissPalette(!win.isDestroyed() && win.isFocused());
  const setupViewLost = () => mainStore().dispatch(SetupMsg.cases.SetupViewLost.make({}));

  const chromeRecoveryFailed = () => {
    paletteViewLost();
    setupViewLost();
  };

  const children = new ChildViews(win.webContents, views, windowScope, {
    publish: (event) => chromeEvents.publish(event),
    lost: (surface) => {
      if (surface === "palette") paletteViewLost();
      else if (surface === "setup") setupViewLost();
    },
    attached: (surface, contents, current) => {
      interceptKeys(contents, "chrome", onKey);

      if (surface === "palette") {
        contents.on("focus", () => {
          if (!current()) return;
          const { palette } = mainStore().get();

          if (palette.open)
            vim.dispatch(
              VimMsgs.cases.ModeRequested.make({
                mode: palette.text === ":" ? "command" : "insert",
              }),
            );
        });
        contents.on("blur", () => {
          if (current() && !win.isDestroyed() && !win.webContents.isCrashed())
            dismissPalette(win.isFocused());
        });
      } else if (surface === "setup") {
        contents.on("focus", () => {
          if (current() && mainStore().get().setup.open)
            vim.dispatch(VimMsgs.cases.ModeRequested.make({ mode: "insert" }));
        });
      } else {
        contents.on("focus", () => {
          runtime.runFork(
            nextTurn.pipe(
              Effect.andThen(
                Effect.sync(() => {
                  if (
                    current() &&
                    !win.isDestroyed() &&
                    mainStore().get().completion.state &&
                    contents.isFocused()
                  )
                    win.webContents.focus();
                }),
              ),
            ),
          );
        });
      }
    },
  });

  win.webContents.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (!mainFrame || inPlace) return;
    children.disconnect();
    mainStore().dispatch(CompletionMsg.cases.CompletionReset.make({}));
  });

  const connectPage = (contents: WebContents, scope: Scope.Scope): PageSenders =>
    runtime.runSync(
      Scope.provide(scope)(
        watchPage(
          contents,
          () => new MessageChannelMain(),
          (message) =>
            PageIntent.match(message, {
              EditsChanged: ({ dirty }) => activity.current(contents)?.edits(dirty),
              TabUnloadChecked: () => {},
              PageBatchApplied: () => {},
              EditableChanged: ({ editable }) => tabViews.setEditable(contents, editable),
              HintClicked: ({ point }) => {
                const model = mainStore().get();

                if (
                  model.vim.mode === "hint" &&
                  tabViews.tab(model.tabs.activeId)?.contents === contents
                )
                  tabViews.tabFor(contents)?.click(point);
              },
              HintsEnded: () => {
                if (tabViews.tab(mainStore().get().tabs.activeId)?.contents === contents)
                  vim.dispatch(VimMsgs.cases.HintsEnded.make({}));
              },
              ContextMenuPicked: ({ id }) => tabViews.tabFor(contents)?.pickContextMenu(id),
            }),
        ),
      ),
    );

  const tabViews = new TabViews(win, views, pagePreload, zoom, {
    watch: (id, contents) => {
      const scope = Scope.forkUnsafe(windowScope);
      runtime.runSync(
        Scope.provide(scope)(
          activity.watch(contents, (busy) => {
            if (tabViews.tab(id)?.contents === contents)
              mainStore().dispatch(TabsMsg.cases.TabActivityChanged.make({ id, busy }));
          }),
        ),
      );
      runtime.runSync(Scope.provide(scope)(adblock.watch(contents)));
      // Chromium can destroy remaining views after the app runtime has shut down.
      const close = () => Effect.runSync(Scope.close(scope, Exit.void));
      Effect.runSync(
        Scope.addFinalizer(
          scope,
          Effect.sync(() => {
            contents.off("destroyed", close);
          }),
        ),
      );
      contents.once("destroyed", close);

      return scope;
    },
    currentUnload: (attempt) => currentUnload(mainStore().get().tabs, attempt),
    canSleep: (id, contents) => {
      const model = mainStore().get();

      return (
        eligible(model.tabs, id) &&
        activity.current(contents)?.busy === false &&
        !contents.isLoading() &&
        !contents.isCurrentlyAudible() &&
        !contents.isDevToolsOpened() &&
        contents.mainFrame.frames.length === 0 &&
        !(isSettingsUrl(contents.getURL()) && model.config.preview?.owner === "settings")
      );
    },
    dispatch: (msg) => mainStore().dispatch(msg),
    key: (input, source) => onKey(input, source),
    isBookmarked: (url) => mainStore().get().library.bookmarked.has(url),
    connectPage,
    settingsOwner: (except) => settingsOwner(mainStore().get().tabs.snapshots, except),
    leftSettings: () => mainStore().dispatch(SettingsMsg.cases.SettingsPageLeft.make({})),
    // Both halves of "the URL changed". Styles key on the URL, not the
    // document, so a SPA changing routes is restyled with nothing reloading.
    navigated: (contents, url, tab, load) => {
      userStyles.applyTo(contents, url);
      library(LibraryMsg.cases.VisitCommitted.make({ tab, load, url, at: Date.now() }));
    },
    titled: (tab, load, title) => library(LibraryMsg.cases.TitleChanged.make({ tab, load, title })),
    gone: (tab) => library(LibraryMsg.cases.TabGone.make({ tab })),
    // SPA route changes are not history: every hash change would drown the
    // real visits.
    inPageNavigation: (contents, url) => userStyles.applyTo(contents, url),
    external: (url, scheme, origin, selfInitiated, contents) =>
      useSync(PromptsGate, (gate) =>
        Effect.sync(() => gate.requestExternal(url, scheme, origin, selfInitiated, contents)),
      ),
  });

  /** The tab verbs as the commands call them; the collection lives in the store. */
  const tabs: TabsAccess & { create(url?: string, background?: boolean): void } = {
    get active() {
      return tabViews.tab(mainStore().get().tabs.activeId);
    },
    create: (url?: string, background: boolean = false) =>
      mainStore().dispatch(
        TabsMsg.cases.TabOpenRequested.make({
          url,
          after: undefined,
          background,
          origin: null,
          opener: null,
        }),
      ),
    closeActive: () => {
      const id = mainStore().get().tabs.activeId;

      if (id !== null) mainStore().dispatch(TabsMsg.cases.TabCloseRequested.make({ id }));
    },
    reopen: () => mainStore().dispatch(TabsMsg.cases.TabReopenRequested.make({})),
    step: (offset) => mainStore().dispatch(TabsMsg.cases.TabStepped.make({ offset })),
    unload: (position) => mainStore().dispatch(TabsMsg.cases.TabUnloadRequested.make({ position })),
    toggleKeep: () => mainStore().dispatch(TabsMsg.cases.TabKeepToggled.make({})),
    select: (position) => mainStore().dispatch(TabsMsg.cases.TabSelected.make({ position })),
  };

  const tabsFiber = runtime.runFork(
    Effect.all(
      [
        project(
          (model) => strip(model.tabs),
          (state) => chrome.state(state),
        ),
        project(
          (model) => activeFind(model.tabs),
          (result) => chrome.findResult(result),
        ),
        project(
          (model) => layout(model.tabs),
          (next) => tabViews.reconcile(next),
        ),
        project(
          (model) => ({
            platform: process.platform,
            maximized: model.window.maximized,
            fullscreen: model.tabs.windowFullscreen,
          }),
          (state) => chrome.windowState(state),
        ),
        ...(process.platform === "darwin"
          ? [
              project(
                (model) => trafficLights(model.window, model.tabs.windowFullscreen),
                (lights) => {
                  if (win.isDestroyed()) return;
                  win.setWindowButtonVisibility(lights.visible);

                  if (lights.position !== null) win.setWindowButtonPosition(lights.position);
                },
              ),
            ]
          : []),
      ],
      { concurrency: "unbounded", discard: true },
    ),
  );

  // The strip's star follows the bookmark set.
  const bookmarksFiber = runtime.runFork(
    project(
      (model) => model.library.bookmarked,
      () => tabViews.refresh(),
    ),
  );

  // Every write, not the URL set: deleting one of two rows for a URL leaves
  // the set as it was, but an open panel still has a row to drop.
  const bookmarkRowsFiber = runtime.runFork(
    Effect.flatMap(Effect.service(BookmarksRepo), (repo) =>
      Stream.runForEach(repo.changes, () => Effect.sync(() => chrome.bookmarksChanged())),
    ),
  );

  const releaseBookmarks = () => {
    bookmarksFiber.interruptUnsafe();
    bookmarkRowsFiber.interruptUnsafe();
  };

  tabManagers.add(tabViews);

  const completionFiber = runtime.runFork(
    project(
      (model) => model.completion,
      ({ state, height, reach }) => {
        if (!state) {
          children.render("overlay", null);
          chromeEvents.publish(ChromeEvent.cases.CompletionInsetChanged.make({ inset: null }));

          return;
        }

        const { bounds, inset } = placeCompletion(
          state.anchor,
          height ?? Number.POSITIVE_INFINITY,
          state.grow,
          win.getContentBounds(),
          reach,
        );

        children.render("overlay", {
          bounds,
          publish: () =>
            chromeEvents.publish(ChromeEvent.cases.CompletionInsetChanged.make({ inset })),
        });
      },
    ),
  );

  const loadChrome = () =>
    loadDocument(win.webContents, "index").catch((error) => {
      if (recovery.closing) return;
      logError("chrome load failed", error);
      chromeRecoveryFailed();
    });

  win.webContents.on("render-process-gone", (_event, details) => {
    if (recovery.closing || win.isDestroyed() || details.reason === "clean-exit") return;
    children.disconnect();
    mainStore().dispatch(CompletionMsg.cases.CompletionReset.make({}));

    if (!recovery.claim(performance.now())) {
      logError("chrome crashed during recovery; not reloading again", details.reason);
      chromeRecoveryFailed();

      return;
    }

    const { palette, setup, tabs: tabState } = mainStore().get();
    const active = tabState.activeId;

    const editingPage =
      active !== null && tabState.editable.get(active) && tabViews.tab(active)?.isFocused();

    if (!palette.open && !setup.open && !editingPage) {
      mainStore().dispatch(VimMsgs.cases.ChromeInputClosed.make({}));
    }

    runtime.runFork(
      Effect.sleep("10 seconds").pipe(
        Effect.andThen(
          Effect.sync(() => {
            if (recovery.reconnecting) chromeRecoveryFailed();
          }),
        ),
        Effect.forkScoped,
        Scope.provide(windowScope),
      ),
    );

    // Chromium may still be delivering the same crash to the child views.
    runtime.runFork(
      nextTurn.pipe(
        Effect.andThen(
          Effect.suspend(() =>
            recovery.closing || win.isDestroyed() ? Effect.void : Effect.promise(loadChrome),
          ),
        ),
        Effect.forkScoped,
        Scope.provide(windowScope),
      ),
    );
  });

  void loadChrome();

  let idleFiber: Fiber.Fiber<void, unknown> | undefined;

  const configureTabs = (config: UserConfig): void => {
    idleFiber?.interruptUnsafe();
    idleFiber = runtime.runFork(
      monitor(config.settings.tabTimers, (msg) => mainStore().dispatch(msg)),
    );
    tabViews.applyCss(themeCss(config));
    mainStore().dispatch(
      TabsMsg.cases.TabsConfigured.make({
        homepage: config.settings.homepage,
        focusPage: config.settings.tabFocusPage,
        timers: config.settings.tabTimers,
      }),
    );
  };

  configureTabs(currentConfig());

  const applyToWindow = (next: UserConfig): void => {
    configureTabs(next);
    chrome.config(next);
  };

  // Throttled: a transfer reports far more often than the panel can show.
  const downloadsFiber = runtime.runFork(
    projectThrottled(
      (model) => model.downloads.items,
      (list) => chrome.downloads(list),
      "100 millis",
    ),
  );

  const messageFiber = runtime.runFork(
    project(
      (model) => model.messages.current,
      (message) => chrome.message(message),
    ),
  );

  const releaseMessages = () => messageFiber.interruptUnsafe();

  const actions = createActions(
    tabs,
    downloads,
    prompts,
    zoom,
    bookmarks,
    win,
    chrome,
    messages,
    systemClipboard,
    shell,
    userStyles,
    () => app.quit(),
    // Read at call time, so a config save changes where the next search goes
    // without the window being recreated.
    () => currentConfig().settings.searchUrl,
    {
      isOn: () => isPalette(currentConfig().settings.layout),
      takesUrlFocus: () => urlFocusOpensPalette(currentConfig().settings.layout),
      summon: (text) => mainStore().dispatch(PaletteMsg.cases.PaletteSummoned.make({ text })),
      close: () => mainStore().dispatch(PaletteMsg.cases.PaletteReplaced.make({})),
    },
    {
      choose: (part, name) => {
        const chosen = {
          recipe: ConfigMsg.cases.RecipeChosen,
          colorscheme: ConfigMsg.cases.ColorschemeChosen,
          appearance: ConfigMsg.cases.AppearanceChosen,
        }[part];

        mainStore().dispatch(chosen.make({ name }));
      },
    },
    {
      open: () => {
        const model = mainStore().get();

        if (model.config.preview?.owner === "settings") {
          messages.warn("save or revert settings before opening setup");

          return;
        }

        mainStore().dispatch(
          SetupMsg.cases.SetupOpened.make({ active: activeSetupChoices(currentConfig()) }),
        );
      },
    },
    {
      open: () => {
        const model = mainStore().get();

        if (model.setup.open || model.setup.saving) {
          messages.warn("finish or cancel setup before opening settings");

          return;
        }

        const settings = settingsOwner(model.tabs.snapshots);

        if (settings === undefined) tabs.create("kvist://settings");
        else mainStore().dispatch(TabsMsg.cases.TabActivated.make({ id: settings }));
      },
    },
  );

  const commands = createCommands(actions);

  /** How the store's Cmds reach this window's code until it moves onto the store. */
  const windowHooks: WindowHooks = {
    tabs: tabViews,
    restoreSession: () => {},
    tabDownloaded: (contents) => tabViews.closeEmptyDownloadTab(contents),
    runCommand: (name, arg) => {
      if (!commands.execute(name, arg)) messages.warn(`unknown command ${name}`);
    },
  };

  const legacy = runtime.runSync(Effect.service(LegacyWindow));

  legacy.current = windowHooks;

  const vim = {
    dispatch: (msg: VimMsg) => mainStore().dispatch(msg),
  };

  const modeFiber = runtime.runFork(
    project(
      (model) => model.vim.mode,
      (mode) => chrome.mode(mode),
    ),
  );

  // The prompt the window shows and the mode the keyboard is in both follow
  // the one queue: a pending question captures normal mode, and answering it
  // hands normal back.
  const promptFiber = runtime.runFork(
    project(
      (model) => promptHead(model.prompts),
      (head) => chrome.prompt(head),
    ),
  );

  const releasePermissions = () => {
    promptFiber.interruptUnsafe();
    downloadsFiber.interruptUnsafe();
    modeFiber.interruptUnsafe();
  };

  // Any key at all ends whatever the echo area is showing, wherever it came
  // from — the page's keys and the chrome's both arrive here.
  const onKey = (input: KeyInput, source: KeySource): boolean => {
    // find.clear swallows Escape in normal mode (Vim#dispatch matches and
    // calls event.preventDefault), which would otherwise be the only chance
    // Chromium's built-in "Escape exits HTML fullscreen" gets — so that has
    // to be reimplemented here, falling out to whatever normal-mode Escape
    // already does, matching every other browser.
    if (input.key === "Escape") {
      mainStore().dispatch(TabsMsg.cases.FullscreenLeaveRequested.make({}));
    }

    // Asked first, on this tick: `before-input-event` must know now whether
    // the key is kept from the page. The update then makes the same step.
    const consumed = resolveKey(mainStore().get().vim, input, source);

    vim.dispatch(VimMsgs.cases.KeyPressed.make({ ...input, source }));

    return consumed;
  };

  // The chrome needs the same treatment as a page: it is a separate
  // webContents, so without this every key pressed while the chrome holds
  // focus is invisible to the mode machine.
  interceptKeys(win.webContents, "chrome", onKey);

  const runCommand = (line: string): void => {
    const [name = "", ...rest] = line.trim().split(/\s+/);

    if (name === "") return;
    const arg = rest.join(" ") || undefined;

    if (!commands.execute(name, arg)) {
      messages.warn(`unknown command :${name}`);
    }
  };

  // Not `runCommand`: a `:` line ends in normal mode, which hands focus back to the page.
  const pressAsKey = (name: CommandName): void => {
    const mode = keyMode(name);

    if (mode !== undefined) vim.dispatch(VimMsgs.cases.ModeRequested.make({ mode }));
    commands.execute(name);
  };

  const E = ChromeEvent.cases;

  const paletteFiber = runtime.runFork(
    project(
      (model) =>
        model.palette.open
          ? {
              ...layout(model.tabs).bounds,
              opening: model.palette,
              size: paletteSize((model.config.current ?? DEFAULT_CONFIG).settings.layout),
            }
          : null,
      (view) => {
        if (!view) {
          children.render("palette", null);
          chromeEvents.publish(E.PaletteClosed.make({}));

          return;
        }

        const {
          opening: { text, seq },
          size,
          ...bounds
        } = view;

        children.render("palette", {
          bounds,
          focus: seq,
          publish: () => chromeEvents.publish(E.PaletteOpened.make({ text, seq, size })),
        });
      },
    ),
  );

  const setupFiber = runtime.runFork(
    project(
      (model) =>
        model.setup.open && model.setup.options
          ? {
              ...layout(model.tabs).bounds,
              seq: model.setup.seq,
              options: model.setup.options,
              saving: model.setup.saving,
              error: model.setup.error ?? undefined,
            }
          : null,
      (view) => {
        if (!view) {
          children.render("setup", null);
          chromeEvents.publish(E.SetupClosed.make({}));

          return;
        }

        const { seq, options, saving, error, ...bounds } = view;
        children.render("setup", {
          bounds,
          focus: seq,
          publish: () => {
            chromeEvents.publish(
              E.SetupOpened.make({ seq, options, draft: mainStore().get().setup.resume }),
            );
            chromeEvents.publish(E.SetupStatus.make({ saving, error }));
          },
        });
      },
    ),
  );

  // Saves before `closed` because `getBounds` on a destroyed window is
  // undefined. `close` fires on every close path (user click, app quit,
  // macOS reopen-by-relaunch) — last-write-wins on the singleton row, so the
  // most recently closed window is what the next launch restores.
  win.on("close", () => {
    if (win.isDestroyed()) return;
    recovery.close();
    children.disconnect();

    // A window closed mid-prompt, with no answer, is not a decision.
    // The chrome rendered the prompt, the user dismissed the window
    // without clicking restore or discard, and the saved row must
    // survive — the next launch should re-prompt. Cancelling removes
    // the entry without firing its callback, so the queue stops showing
    // a question that nobody answered.
    const promptStillPending = sessionRestorePending(mainStore().get().prompts);

    mainStore().dispatch(PromptsMsg.cases.SessionRestoreAbandoned.make({}));

    const snapshot = sessionTabs(mainStore().get().tabs, (id, url) => tabViews.capture(id, url));

    if (snapshot === null) {
      // No tabs at close time has two meanings now: the user closed
      // every tab they had open, or the prompt was never answered
      // (no tabs were ever created). Distinguish by asking the queue —
      // a still-pending session-restore means the user closed mid-
      // prompt, and the saved row must survive so the next launch can
      // ask again.
      if (!promptStillPending) {
        // The prompt was answered and the user closed what they had —
        // either their only tab (the discard branch's homepage) or
        // every tab of a restored session. Wiping the row makes the
        // next launch look like a fresh first launch, which is what
        // closing everything means.
        library(LibraryMsg.cases.SessionEmptied.make({}));
      }

      return;
    }

    const bounds = win.getBounds();
    library(
      LibraryMsg.cases.SessionClosed.make({
        state: {
          tabs: snapshot.tabs,
          activeIndex: snapshot.activeIndex,
          width: bounds.width,
          height: bounds.height,
          x: bounds.x,
          y: bounds.y,
        },
        at: Date.now(),
      }),
    );
  });

  const maximizedChanged = (maximized: boolean) => () =>
    mainStore().dispatch(WindowMsg.cases.WindowMaximizedChanged.make({ maximized }));

  win.on("maximize", maximizedChanged(true));
  win.on("unmaximize", maximizedChanged(false));

  function pressWindowControl(control: WindowControl): void {
    if (control === "minimize") win.minimize();
    else if (control === "close") win.close();
    else if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  }

  win.on("closed", () => {
    configFiber?.interruptUnsafe();
    idleFiber?.interruptUnsafe();
    Effect.runSync(Scope.close(windowScope, Exit.void));
    tabManagers.delete(tabViews);
    tabsFiber.interruptUnsafe();
    completionFiber.interruptUnsafe();
    paletteFiber.interruptUnsafe();
    setupFiber.interruptUnsafe();
    mainStore().dispatch(TabsMsg.cases.TabWindowClosed.make({}));
  });

  // The window follows the config in force: now, and after every save.
  let configFiber: Fiber.Fiber<void, unknown> | undefined;

  win.webContents.once("did-finish-load", () => {
    mark("chrome-loaded");
    configFiber = runtime.runFork(
      project(
        (model) => model.config.current,
        (config) => {
          if (config !== null) applyToWindow(config);
        },
      ),
    );

    // The observer already wired `chrome.prompt` to the queue head on
    // subscribe, and a question asked during page load (none today, but
    // possible) would already have reached the chrome by the time we get
    // here. Nothing else to push.
    if (saved !== null) {
      // Ask before restoring: a relaunch with a saved session used to
      // resurrect tabs the user had no chance to discard, and the prompt
      // would not be dismissed except by answering it. Asking makes
      // "discard" reachable and gives the user a clear exit from the
      // last session. Permission prompts go through the same queue, so the
      // chrome line is one component and y/n/Escape one keybind set.
      const restore = (allow: boolean): void => {
        windowHooks.restoreSession = () => {};

        if (!allow) {
          // Same path as a fresh launch: one homepage tab.
          tabs.create();

          return;
        }

        mainStore().dispatch(
          TabsMsg.cases.SessionTabsRestored.make({
            tabs: saved.tabs,
            activeIndex: saved.activeIndex,
            lazy: currentConfig().settings.tabRestore === "lazy",
          }),
        );
      };

      windowHooks.restoreSession = restore;
      mainStore().dispatch(
        PromptsMsg.cases.SessionRestoreAsked.make({ tabCount: saved.tabs.length }),
      );
    } else {
      tabs.create();
    }
  });

  const releaseChrome = serve(
    "chrome",
    runtime,
    win.webContents,
    RpcServer.make(ChromeRpcs).pipe(
      Effect.provide(
        ChromeRpcs.toLayer({
          Subscribe: () => chromeEvents.stream,
          OmniboxSuggestions: ({ query, source }) =>
            timedEffect(
              `completion.${source}`,
              omniboxSuggestions(query, strip(mainStore().get().tabs)),
            ),
          CommandCompletions: ({ line }) => Effect.sync(() => completeCommand(line)),
          BookmarkRows: ({ query }) => bookmarkRows(query),
          Dispatch: (message) =>
            Effect.sync(() =>
              ChromeIntent.match(message, {
                PaletteSubmitted: ({ text }) => {
                  dismissPalette(true);

                  if (text.trim() === "") return;
                  tabs.active?.navigate(resolveUrl(text, currentConfig().settings.searchUrl));
                },
                PalettePicked: ({ candidate }) => {
                  dismissPalette(true);
                  acceptOmnibox(candidate, {
                    navigate: (url) => tabs.active?.navigate(url),
                    activate: (id) => mainStore().dispatch(TabsMsg.cases.TabActivated.make({ id })),
                  });
                },
                // Closed first, so a command that opens something else gets the focus.
                PaletteCommand: ({ line }) => {
                  dismissPalette(false);
                  runCommand(line);
                  vim.dispatch(VimMsgs.cases.ModeRequested.make({ mode: modeAfter(line) }));
                },
                PaletteDismissed: () => dismissPalette(true),

                SetupChoicesChanged: ({ choices, touched }) =>
                  mainStore().dispatch(
                    SetupMsg.cases.SetupChoicesChanged.make({ choices, touched }),
                  ),
                SetupFinished: ({ choices, touched }) =>
                  mainStore().dispatch(SetupMsg.cases.SetupFinished.make({ choices, touched })),
                SetupSkipped: () => mainStore().dispatch(SetupMsg.cases.SetupSkipped.make({})),
                SetupCancelled: () => mainStore().dispatch(SetupMsg.cases.SetupCancelled.make({})),
                ChromeConnected: () => {
                  recovery.connected(performance.now());
                  children.connect();
                },
                ChildPrepared: ({ surface, id, ready }) => children.prepared(surface, id, ready),
                ContentRectMeasured: ({ rect, radius }) =>
                  mainStore().dispatch(TabsMsg.cases.ContentRectMeasured.make({ rect, radius })),
                ChromeBackgroundMeasured: ({ color }) => win.setBackgroundColor(color),
                WindowControlsMeasured: ({ rect }) =>
                  mainStore().dispatch(WindowMsg.cases.WindowControlsMeasured.make({ rect })),
                WindowControlPressed: ({ control }) => pressWindowControl(control),
                TabRequested: ({ url }) => tabs.create(url),
                TabCloseRequested: ({ id }) =>
                  mainStore().dispatch(TabsMsg.cases.TabCloseRequested.make({ id })),
                TabActivated: ({ id }) =>
                  mainStore().dispatch(TabsMsg.cases.TabActivated.make({ id })),
                NavigationRequested: ({ url }) => tabs.active?.navigate(url),
                BackRequested: () => tabs.active?.goBack(),
                ForwardRequested: () => tabs.active?.goForward(),
                ReloadRequested: () => tabs.active?.reload(),
                DevToolsToggled: () => tabs.active?.toggleDevTools(),
                FindRequested: ({ query }) => tabs.active?.find(query),
                FindStopped: () => tabs.active?.stopFind(),
                ModeRequested: ({ mode }) =>
                  vim.dispatch(VimMsgs.cases.ModeRequested.make({ mode })),
                AddressEditRequested: () => pressAsKey("focus.omnibox"),
                DownloadCancelRequested: ({ id }) =>
                  mainStore().dispatch(DownloadsMsg.cases.DownloadCancelRequested.make({ id })),
                BookmarkRemoveRequested: ({ id }) =>
                  library(LibraryMsg.cases.BookmarkRemoveRequested.make({ id })),
                PromptAnswered: ({ id, allow }) =>
                  mainStore().dispatch(PromptsMsg.cases.PromptAnswered.make({ id, allow })),
                CommandEntered: ({ line }) => {
                  runCommand(line);
                  // A typed `:foo` ends in normal mode, or in the mode its
                  // command declares. Button-driven intents must not take
                  // this path, or a click would drop the mode out from under
                  // someone typing.
                  vim.dispatch(VimMsgs.cases.ModeRequested.make({ mode: modeAfter(line) }));
                },
                ChromeFocusRequested: () => win.webContents.focus(),
                CompletionMeasured: ({ height, reach }) =>
                  mainStore().dispatch(
                    CompletionMsg.cases.CompletionMeasured.make({ height, reach }),
                  ),
                CompletionOverlayChanged: ({ state }) =>
                  mainStore().dispatch(CompletionMsg.cases.CompletionChanged.make({ state })),
              }),
            ),
        }),
      ),
    ),
  );

  // ipcMain is process-global; these belong to this window.
  win.on("closed", () => {
    releaseChrome();

    if (legacy.current === windowHooks) legacy.current = undefined;
    releaseMessages();
    releasePermissions();
    releaseBookmarks();
  });
}
