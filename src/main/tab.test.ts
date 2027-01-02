import { EventEmitter } from "node:events";
import { Deferred, Effect, Exit, Redacted, Scope } from "effect";
import { expect, test, vi } from "vite-plus/test";
import type { FindResult } from "../shared/schema/browser";
import { PageEvent } from "../shared/rpc/page";
import { pageLink, type PageSenders } from "./links";
import { errorPageTarget, formatErrorPageUrl } from "./error-page";
import type { PageHost } from "./page-host";
import { savedHistory } from "./session-state";
import { Tab, type TabCallbacks } from "./tab";
import { clamp, type ZoomStoreAccess } from "./zoom";

/** Per-origin zoom in memory, standing in for the zoom repository. */
function memoryZoom(): ZoomStoreAccess {
  const levels = new Map<string, number>();

  return {
    get: (origin) => levels.get(origin) ?? 0,
    set: (origin, level) => void levels.set(origin, clamp(level)),
  };
}

/**
 * The in-memory adapter at the `PageHost` seam. Records what a Tab asked
 * Chromium to do, and lets a test fire the events Chromium would have.
 */
function createHost() {
  const events = new EventEmitter();
  const loaded: string[] = [];
  const sent: { channel: string; payload?: unknown }[] = [];
  const finds: { query: string; options?: unknown }[] = [];

  const state = {
    url: "",
    canGoBack: false,
    canGoForward: false,
    index: 0,
    requestId: 0,
    webContentsReads: 0,
  };

  const calls = { stopFind: 0, focus: 0, crash: 0, close: 0 };
  let zoomLevel = 0;
  const zoomHistory: number[] = [];
  let openHandler: ((details: { url: string; disposition: string }) => unknown) | undefined;

  const webContents = {
    on: (event: string, listener: (...args: unknown[]) => void) => events.on(event, listener),
    once: (event: string, listener: (...args: unknown[]) => void) => events.once(event, listener),
    removeListener: (event: string, listener: (...args: unknown[]) => void) =>
      events.removeListener(event, listener),
    loadURL: (url: string) => {
      loaded.push(url);
      state.url = url;

      return Promise.resolve();
    },
    getURL: () => state.url,
    reload: () => {},
    stop: vi.fn(),
    navigationHistory: {
      restore: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      getActiveIndex: () => state.index,
      getAllEntries: vi.fn<() => ReadonlyArray<Electron.NavigationEntry>>().mockReturnValue([]),
      getEntryAtIndex: vi.fn<(index: number) => { url: string; pageState?: string }>(),
      goToIndex: vi.fn<(index: number) => void>(),
      canGoBack: () => state.canGoBack,
      canGoForward: () => state.canGoForward,
      goBack: () => {},
      goForward: () => {},
    },
    findInPage: (query: string, options?: unknown) => {
      finds.push({ query, options });

      return ++state.requestId;
    },
    stopFindInPage: () => {
      calls.stopFind++;
    },
    focus: () => {
      calls.focus++;
    },
    isFocused: () => true,
    sendInputEvent: () => {},
    cut: () => {},
    copy: () => {},
    paste: () => {},
    selectAll: () => {},
    inspectElement: () => {},
    close: () => {
      calls.close++;
    },
    isDestroyed: () => false,
    forcefullyCrashRenderer: () => {
      calls.crash++;
    },
    setWindowOpenHandler: (handler: (details: { url: string; disposition: string }) => unknown) => {
      openHandler = handler;
    },
    isDevToolsOpened: () => false,
    openDevTools: () => {},
    closeDevTools: () => {},
    insertCSS: () => Promise.resolve(""),
    removeInsertedCSS: () => Promise.resolve(),
    setZoomLevel: (level: number) => {
      zoomHistory.push(level);

      // Mock Chromium's clamp at the edges.
      if (level < -2.8) zoomLevel = -2.8;
      else if (level > 5.7) zoomLevel = 5.7;
      else zoomLevel = level;
    },
    getZoomLevel: () => zoomLevel,
  };

  // The session moving the level without the tab asking — a same-origin
  // sibling's zoom propagating — as opposed to a call the tab made itself.
  const setLiveZoom = (level: number): void => {
    zoomLevel = level;
  };

  // SAFETY: partial stub — Tab only touches the members defined here.
  const host = {
    get webContents() {
      state.webContentsReads++;

      return webContents;
    },
    setVisible: () => {},
    setBounds: () => {},
    setBorderRadius: () => {},
  } as unknown as PageHost;

  return {
    host,
    webContents,
    loaded,
    sent,
    finds,
    state,
    calls,
    emit: (event: string, ...args: unknown[]) => void events.emit(event, ...args),
    openWindow: (url: string, disposition = "foreground-tab") =>
      openHandler?.({ url, disposition }),
    getZoomLevel: () => zoomLevel,
    getZoomHistory: () => zoomHistory,
    setLiveZoom,
  };
}

/** What the tab said to its page, as the calls it made. */
function recordSends(sent: { channel: string; payload?: unknown }[]): PageSenders {
  const record =
    (channel: string) =>
    (payload?: unknown): void =>
      void sent.push(payload === undefined ? { channel } : { channel, payload });

  return {
    checkEdits: () => Effect.succeed(false),
    pageBlur: record("pageBlur"),
    pageScroll: record("pageScroll"),
    hintsShow: record("hintsShow"),
    hintsKey: record("hintsKey"),
    hintsHide: record("hintsHide"),
    contextMenu: record("contextMenu"),
  };
}

function createTab(
  overrides: Partial<TabCallbacks> = {},
  zoom?: ZoomStoreAccess,
  restored = false,
) {
  const host = createHost();

  const callbacks: TabCallbacks = {
    changed: vi.fn(),
    died: vi.fn(),
    sent: vi.fn(),
    openRequest: vi.fn(),
    found: vi.fn(),
    editable: vi.fn(),
    inPageNavigation: vi.fn(),
    navigated: vi.fn(),
    titled: vi.fn(),
    key: vi.fn(() => false),
    copyText: vi.fn(),
    menuCss: () => ".kv-menu {}",
    isBookmarked: () => false,
    externalRequest: vi.fn(),
    fullscreenChange: vi.fn(),
    settingsNavigation: () => true,
    settingsViewRejected: vi.fn(),
    leftSettings: vi.fn(),
    connect: () => recordSends(host.sent),
    ...overrides,
  };

  const scope = Scope.makeUnsafe();

  return {
    tab: new Tab(
      1,
      host.host,
      callbacks,
      zoom ?? memoryZoom(),
      "https://a.example",
      scope,
      restored,
    ),
    scope,
    host,
    callbacks,
  };
}

/** Chromium's listeners all take an event object first. */
const EVENT = {};

/** The `context-menu` params, with only the fields a test cares about set. */
const menuParams = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  x: 0,
  y: 0,
  linkURL: "",
  srcURL: "",
  mediaType: "none",
  isEditable: false,
  editFlags: {},
  selectionText: "",
  ...overrides,
});

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test("only an address after the first counts as sending the tab somewhere", () => {
  const sent = vi.fn();
  const { tab } = createTab({ sent });

  tab.navigate("https://a.example/");
  expect(sent).not.toHaveBeenCalled();
  tab.navigate("mailto:someone@a.example");
  expect(sent).not.toHaveBeenCalled();
  tab.navigate("https://b.example/");
  expect(sent).toHaveBeenCalledOnce();
});

test("restoring uses the exact history and does not also navigate", async () => {
  const { tab, host } = createTab();
  const url = "https://a.example/";

  const raw = {
    entries: [
      { url, title: "A" },
      { url: "https://b.example/", title: "B" },
    ],
    index: 0,
  };

  tab.restore(savedHistory(url, raw)!);
  await flush();
  expect(host.webContents.navigationHistory.restore).toHaveBeenCalledWith(raw);
  expect(host.loaded).toEqual([]);
});

test("a rejected restore cannot overwrite a newer navigation", async () => {
  for (const newer of [false, true]) {
    const { tab, host } = createTab();
    const url = "https://a.example";

    host.webContents.navigationHistory.restore.mockRejectedValue(new Error("bad history"));
    tab.restore(savedHistory(url, { entries: [{ url, title: "A" }], index: 0 })!);

    if (newer) tab.navigate("https://new.example/");
    await flush();
    expect(host.loaded).toEqual([newer ? "https://new.example/" : url]);
  }
});

test("saving during a restore keeps the original history until Chromium confirms it", async () => {
  const { tab, host } = createTab();
  const url = tab.snapshot().url;

  const original = savedHistory(url, {
    entries: [
      { url, title: "Original", pageState: "YWJj" },
      { url: "https://forward.example/", title: "Forward" },
    ],
    index: 0,
  })!;

  const live = [{ url, title: "Live" }];
  const pending = Promise.withResolvers<void>();

  host.webContents.navigationHistory.restore.mockReturnValue(pending.promise);
  host.webContents.navigationHistory.getAllEntries.mockReturnValue(live);
  tab.restore(original);

  expect(tab.captureHistory(url)).toBe(original);
  pending.resolve();
  await flush();
  expect(Redacted.value(tab.captureHistory(url)!)).toEqual({ entries: live, index: 0 });
});

test("a successful URL fallback does not replace the unrestored history", async () => {
  const { tab, host } = createTab();
  const url = tab.snapshot().url;

  const original = savedHistory(url, {
    entries: [
      { url: "https://back.example/", title: "Back" },
      { url, title: "Current", pageState: "YWJj" },
    ],
    index: 1,
  })!;

  host.webContents.navigationHistory.restore.mockRejectedValue(new Error("bad history"));
  tab.restore(original);
  await flush();
  expect(host.loaded).toEqual([url]);

  host.webContents.navigationHistory.getAllEntries.mockReturnValue([{ url, title: "Fallback" }]);
  host.emit("did-navigate", EVENT);
  expect(tab.captureHistory(url)).toBe(original);

  const other = "https://new.example/";
  tab.navigate(other);
  const latest = [{ url: other, title: "New" }];
  host.webContents.navigationHistory.getAllEntries.mockReturnValue(latest);
  host.emit("did-navigate", EVENT);
  expect(Redacted.value(tab.captureHistory(other)!)).toEqual({ entries: latest, index: 0 });

  tab.navigate(url);
  const revisited = [{ url, title: "Revisited" }];
  host.webContents.navigationHistory.getAllEntries.mockReturnValue(revisited);
  host.emit("did-navigate", EVENT);
  expect(Redacted.value(tab.captureHistory(url)!)).toEqual({ entries: revisited, index: 0 });
});

test("a later same-URL navigation replaces fallback recovery", async () => {
  const { tab, host } = createTab();
  const url = tab.snapshot().url;
  const saved = [{ url, title: "Original", pageState: "YWJj" }];

  host.webContents.navigationHistory.restore.mockRejectedValue(new Error("bad history"));
  tab.restore(savedHistory(url, { entries: saved, index: 0 })!);
  await flush();
  host.emit("did-navigate", EVENT);
  tab.navigate(url);
  const latest = [{ url, title: "Reloaded", pageState: "ZGVm" }];
  host.webContents.navigationHistory.getAllEntries.mockReturnValue(latest);
  host.emit("did-navigate", EVENT);
  expect(Redacted.value(tab.captureHistory(url)!)).toEqual({ entries: latest, index: 0 });
});

test("a fallback redirect saves the original entry beside the new page", async () => {
  const { tab, host } = createTab();
  const url = tab.snapshot().url;
  const redirected = "https://redirected.example/";

  const back = { url: "https://back.example/", title: "Back" };
  const entry = { url, title: "Original", pageState: "YWJj" };
  const forward = { url: "https://forward.example/", title: "Forward" };
  host.webContents.navigationHistory.restore.mockRejectedValue(new Error("bad history"));
  tab.restore(savedHistory(url, { entries: [back, entry, forward], index: 1 })!);
  await flush();

  expect(host.loaded).toEqual([url]);
  const current = { url: redirected, title: "Redirected", pageState: "ZGVm" };
  host.state.url = redirected;
  host.webContents.navigationHistory.getAllEntries.mockReturnValue([current]);
  host.emit("did-navigate", EVENT);

  expect(Redacted.value(tab.captureHistory(redirected)!)).toEqual({
    entries: [back, entry, current, forward],
    index: 2,
  });
});

test("an oversized combined snapshot never replaces the original recovery entries", async () => {
  const big = (bytes: number) => "a".repeat(bytes);

  for (const redirect of [true, false]) {
    const { tab, host } = createTab();
    const url = tab.snapshot().url;
    const target = redirect ? "https://redirected.example/" : url;
    const back = { url: "https://back.example/", title: "Back", pageState: big(900_000) };
    const entry = { url, title: "Original", pageState: big(900_000) };
    const original = savedHistory(url, { entries: [back, entry], index: 1 })!;

    host.webContents.navigationHistory.restore.mockRejectedValue(new Error("bad history"));
    tab.restore(original);
    await flush();
    host.state.url = target;
    const baseline = { url: target, title: "Fallback", pageState: "YWJj" };
    host.webContents.navigationHistory.getAllEntries.mockReturnValue([baseline]);
    host.webContents.navigationHistory.getEntryAtIndex.mockReturnValue(baseline);
    host.emit("did-navigate", EVENT);
    host.emit("did-finish-load", EVENT);

    const current = { ...baseline, pageState: big(1_300_000) };
    host.webContents.navigationHistory.getAllEntries.mockReturnValue([current]);
    const saved = Redacted.value(tab.captureHistory(target)!);

    if (redirect) {
      expect(saved.entries.map(({ url: at }) => at)).toEqual([back.url, url, target]);
      expect(saved.index).toBe(2);
      expect(saved.entries[0]?.pageState).toBe(back.pageState);
    } else {
      expect(saved).toEqual(Redacted.value(original));
    }
  }
});

test("same-URL replaceState keeps Back and Forward alongside new fallback state", async () => {
  const { tab, host } = createTab();
  const url = tab.snapshot().url;

  const back = { url: "https://back.example/", title: "Back", pageState: "YWJj" };
  const entry = { url, title: "Original", pageState: "ZGVm" };
  const forward = { url: "https://forward.example/", title: "Forward" };
  const history = savedHistory(url, { entries: [back, entry, forward], index: 1 })!;

  host.webContents.navigationHistory.restore.mockRejectedValue(new Error("bad history"));
  tab.restore(history);
  await flush();

  const baseline = { url, title: "Fallback", pageState: "Z2hp" };
  host.webContents.navigationHistory.getAllEntries.mockReturnValue([baseline]);
  host.webContents.navigationHistory.getEntryAtIndex.mockReturnValue(baseline);
  host.emit("did-navigate", EVENT);
  host.emit("did-finish-load", EVENT);
  host.emit("did-navigate-in-page", EVENT, url, true);
  host.emit("did-navigate-in-page", EVENT, "https://frame.example/", false);
  expect(tab.captureHistory(url)).toBe(history);

  const current = { ...baseline, pageState: "amts" };
  host.webContents.navigationHistory.getAllEntries.mockReturnValue([current]);
  expect(Redacted.value(tab.captureHistory(url)!)).toEqual({
    entries: [back, current, forward],
    index: 1,
  });

  const route = `${url}/next`;
  host.state.url = route;
  host.webContents.navigationHistory.getAllEntries.mockReturnValue([{ url: route, title: "Next" }]);
  host.emit("did-navigate-in-page", EVENT, route, true);
  expect(Redacted.value(tab.captureHistory(route)!).entries.map(({ url }) => url)).toEqual([route]);
});

test("the unload check waits for a reply with the same request ID", async () => {
  const page = pageLink((event) => {
    if (!PageEvent.guards.TabUnloadCheckRequested(event)) return false;
    page.checkedEdits(event.request - 1, false);
    page.checkedEdits(event.request, true);

    return true;
  });

  const clean = await Effect.runPromise(page.send.checkEdits());

  expect(clean).toBe(true);
});

test("a clean acknowledgment for a previous document cannot approve unloading", async () => {
  const reply = Deferred.makeUnsafe<boolean>();

  const { host, tab } = createTab({
    connect: () => ({ ...recordSends([]), checkEdits: () => Deferred.await(reply) }),
  });

  host.state.url = "https://a.example";
  host.emit("did-navigate", EVENT);
  const pending = Effect.runPromise(tab.checkEdits());
  host.emit("did-navigate", EVENT);
  await Effect.runPromise(Deferred.succeed(reply, true));

  expect(await pending).toBe(false);
});

test("downloads close only new tabs that have not committed a page", () => {
  const fresh = createTab();
  const restored = createTab({}, undefined, true);

  expect(fresh.tab.shouldDiscardAfterDownload).toBe(true);
  expect(restored.tab.shouldDiscardAfterDownload).toBe(false);
  fresh.host.state.url = "https://example.com/";
  expect(fresh.tab.shouldDiscardAfterDownload).toBe(false);
});

test("the snapshot follows the page", () => {
  const { tab, host } = createTab();

  host.emit("page-title-updated", EVENT, "Example");
  host.emit("did-stop-loading", EVENT);
  host.emit("page-favicon-updated", EVENT, ["https://a.example/icon.png"]);
  host.state.canGoBack = true;

  expect(tab.snapshot()).toEqual({
    id: 1,
    title: "Example",
    url: "https://a.example",
    favicon: "https://a.example/icon.png",
    loading: false,
    canGoBack: true,
    canGoForward: false,
    zoomLevel: 0,
    bookmarked: false,
  });
});

test("the snapshot asks whether its URL is bookmarked", () => {
  const isBookmarked = vi.fn((url: string) => url === "https://a.example");
  const { tab } = createTab({ isBookmarked });

  expect(tab.snapshot().bookmarked).toBe(true);
  expect(isBookmarked).toHaveBeenCalledWith("https://a.example");
});

test("one failure reported twice renders one error page", () => {
  const { tab: _tab, host } = createTab();
  const fail = ["did-fail-load", "did-fail-provisional-load"];

  for (const event of fail) {
    host.emit(event, EVENT, -105, "ERR_NAME_NOT_RESOLVED", "https://gone.example", true);
  }

  expect(host.loaded).toHaveLength(1);
  expect(errorPageTarget(host.loaded[0]!)?.url).toBe("https://gone.example");
});

test("a retry of the same URL renders the error page again", () => {
  const { host } = createTab();

  const fail = (): void => {
    host.emit("did-fail-load", EVENT, -105, "ERR_NAME_NOT_RESOLVED", "https://gone.example", true);
  };

  fail();
  // The retry link navigates back to the URL that failed.
  host.emit("did-start-navigation", EVENT, "https://gone.example", false, true);
  fail();

  expect(host.loaded).toHaveLength(2);
});

test("loading the error page does not clear the dedupe", () => {
  const { host } = createTab();
  host.emit("did-fail-load", EVENT, -105, "ERR_NAME_NOT_RESOLVED", "https://gone.example", true);
  // Our own error page starting to load is a main-frame navigation too.
  host.emit("did-start-navigation", EVENT, host.loaded[0], false, true);
  host.emit(
    "did-fail-provisional-load",
    EVENT,
    -105,
    "ERR_NAME_NOT_RESOLVED",
    "https://gone.example",
    true,
  );

  expect(host.loaded).toHaveLength(1);
});

test("an error page that fails does not stack another on top", () => {
  const { host } = createTab();

  const errorUrl = formatErrorPageUrl({
    code: -105,
    description: "boom",
    url: "https://a.example",
  });

  host.emit("did-fail-load", EVENT, -105, "ERR_FAILED", errorUrl, true);

  expect(host.loaded).toEqual([]);
});

test("an aborted load and a sub-frame failure are not the tab's to explain", () => {
  const { host } = createTab();

  host.emit("did-fail-load", EVENT, -3, "ERR_ABORTED", "https://a.example", true);
  host.emit(
    "did-fail-load",
    EVENT,
    -105,
    "ERR_NAME_NOT_RESOLVED",
    "https://a.example/frame",
    false,
  );

  expect(host.loaded).toEqual([]);
});

test("a hung page is crashed so the failure has somewhere to render", () => {
  const { host } = createTab();
  host.emit("unresponsive", EVENT);
  expect(host.calls.crash).toBe(1);
});

test("a crashed renderer gets the error page, a clean exit does not", () => {
  const { host } = createTab();

  host.emit("render-process-gone", EVENT, { reason: "clean-exit" });
  expect(host.loaded).toEqual([]);

  host.emit("render-process-gone", EVENT, { reason: "crashed" });
  expect(errorPageTarget(host.loaded[0]!)?.description).toBe("crashed");
});

test("a stale find result is ignored", () => {
  const found = vi.fn<(result: FindResult | null) => void>();
  const { tab, host } = createTab({ found });

  tab.find("needle");
  const current = host.state.requestId;
  host.emit("found-in-page", EVENT, { requestId: current - 1, matches: 9, activeMatchOrdinal: 9 });
  expect(found).not.toHaveBeenCalled();

  host.emit("found-in-page", EVENT, { requestId: current, matches: 2, activeMatchOrdinal: 1 });
  expect(found).toHaveBeenCalledWith({ query: "needle", matches: 2, active: 1 });
});

test("navigating ends the search rather than merely forgetting it", () => {
  const found = vi.fn<(result: FindResult | null) => void>();
  const { tab, host } = createTab({ found });

  tab.find("needle");
  host.emit("did-navigate", EVENT);

  expect(host.calls.stopFind).toBe(1);
  expect(found).toHaveBeenLastCalledWith(null);
  expect(tab.findResult).toBeNull();
});

test("n and N continue the query the prompt left behind", () => {
  const { tab, host } = createTab();

  tab.findNext(true);
  expect(host.finds).toEqual([]);

  tab.find("needle");
  tab.findNext(false);
  expect(host.finds.at(-1)).toEqual({
    query: "needle",
    options: { forward: false, findNext: true },
  });
});

test("an emptied prompt stops the search", () => {
  const { tab, host } = createTab();
  tab.find("needle");
  tab.find("");
  expect(host.calls.stopFind).toBe(1);
});

test("window.open asks for a sibling once Chromium has left window creation, with the opener's origin", async () => {
  const openRequest = vi.fn<(url: string, background: boolean, origin: string | null) => void>();
  const { host } = createTab({ openRequest });
  host.state.url = "https://opener.example";

  expect(host.openWindow("https://opened.example", "background-tab")).toEqual({ action: "deny" });
  expect(openRequest).not.toHaveBeenCalled();

  await flush();
  expect(openRequest).toHaveBeenCalledWith(
    "https://opened.example",
    true,
    "https://opener.example",
  );
});

test("a tab stays protected until every deferred open reaches its handler", async () => {
  const openRequest = vi.fn();
  const { tab, host } = createTab({ openRequest });
  host.openWindow("https://first.example/");

  const between = new Promise<boolean>((resolve) =>
    setImmediate(() => resolve(tab.hasPendingOpen)),
  );

  host.openWindow("https://second.example/");
  expect(tab.hasPendingOpen).toBe(true);
  expect(await between).toBe(true);
  await flush();
  expect(openRequest).toHaveBeenCalledTimes(2);
  expect(tab.hasPendingOpen).toBe(false);
});

test("closing the tab still cancels a deferred open", async () => {
  const openRequest = vi.fn();
  const { tab, host } = createTab({ openRequest });
  host.openWindow("https://opened.example/");
  tab.close();
  await flush();
  expect(openRequest).not.toHaveBeenCalled();
  expect(tab.hasPendingOpen).toBe(false);
});

test("window.open's origin is read before the deferral, not after the opener navigates away", async () => {
  // A page can call window.open and then navigate itself elsewhere in the
  // same tick; the deferred openRequest must still attribute the ask to
  // whoever actually called window.open, not whatever the tab shows later.
  const openRequest = vi.fn<(url: string, background: boolean, origin: string | null) => void>();
  const { host } = createTab({ openRequest });
  host.state.url = "https://opener.example";

  host.openWindow("https://opened.example", "background-tab");
  host.state.url = "https://attacker.example";

  await flush();
  expect(openRequest).toHaveBeenCalledWith(
    "https://opened.example",
    true,
    "https://opener.example",
  );
});

test("a page that closed itself is reported once", async () => {
  const died = vi.fn();
  const { host } = createTab({ died });

  host.emit("destroyed");
  await flush();

  expect(died).toHaveBeenCalledTimes(1);
});

test("a tab closed by us does not report a death", async () => {
  const died = vi.fn();
  const { tab, host } = createTab({ died });

  tab.close();
  host.emit("destroyed");
  await flush();

  expect(host.calls.close).toBe(1);
  expect(died).not.toHaveBeenCalled();
});

test("a duplicate settings navigation is refused before its document loads", () => {
  const settingsNavigation = vi.fn(() => false);
  const preventDefault = vi.fn();
  const { host } = createTab({ settingsNavigation });

  host.emit("did-start-navigation", { preventDefault }, "kvist://settings", false, true);

  expect(settingsNavigation).toHaveBeenCalledWith(false);
  expect(preventDefault).toHaveBeenCalledTimes(1);
  expect(host.webContents.stop).not.toHaveBeenCalled();
});

test("a Settings handoff stops navigation in an established tab", async () => {
  const settingsNavigation = vi.fn(() => false);
  const { host } = createTab({ settingsNavigation });

  host.state.url = "https://example.com/";
  host.emit("did-navigate", EVENT);
  host.emit("did-start-navigation", { preventDefault: vi.fn() }, "kvist://settings/", false, true);

  expect(settingsNavigation).toHaveBeenCalledWith(true);
  expect(host.webContents.stop).not.toHaveBeenCalled();
  await flush();
  expect(host.webContents.stop).toHaveBeenCalledOnce();
  expect(host.calls.close).toBe(0);
});

test("a deferred settings stop leaves a newer navigation alone", async () => {
  const { host } = createTab({ settingsNavigation: () => false });
  host.state.url = "https://example.com/";
  host.emit("did-navigate", EVENT);
  host.emit("did-start-navigation", { preventDefault: vi.fn() }, "kvist://settings/", false, true);
  host.emit("did-start-navigation", EVENT, "https://next.example/", false, true);
  await flush();
  expect(host.webContents.stop).not.toHaveBeenCalled();
});

test("a competing Settings commit replaces the view at its prior entry", async () => {
  const settingsViewRejected = vi.fn();
  const { host, tab } = createTab({ settingsNavigation: () => false, settingsViewRejected });
  const url = "https://example.com/";
  const settings = "kvist://settings/";

  const entries = [
    { url: settings, title: "Settings" },
    { url, title: "Previous", pageState: "YWJj" },
  ];

  host.state.url = url;
  host.state.index = 1;
  host.emit("did-navigate", EVENT);
  host.emit("did-start-navigation", { preventDefault: vi.fn() }, settings, false, true);
  host.state.url = settings;
  host.state.index = 0;
  host.webContents.navigationHistory.getAllEntries.mockReturnValue(entries);
  host.emit("did-navigate", EVENT);
  host.emit("did-navigate-in-page", EVENT, settings, true);

  expect(settingsViewRejected).not.toHaveBeenCalled();
  await flush();
  expect(host.webContents.stop).not.toHaveBeenCalled();
  expect(settingsViewRejected).toHaveBeenCalledOnce();
  expect(Redacted.value(settingsViewRejected.mock.calls[0]![0])).toEqual({ entries, index: 1 });
  expect(tab.snapshot().url).toBe(url);
});

test("a competing Settings view waits for a newer navigation to settle before replacement", async () => {
  const settingsViewRejected = vi.fn();
  const { host } = createTab({ settingsNavigation: () => false, settingsViewRejected });
  host.state.url = "https://example.com/";
  host.emit("did-navigate", EVENT);
  host.state.url = "kvist://settings/";
  host.emit("did-navigate", EVENT);
  host.emit("did-start-navigation", EVENT, "https://next.example/", false, true);
  await flush();
  expect(settingsViewRejected).not.toHaveBeenCalled();

  host.emit("did-stop-loading", EVENT);
  await flush();
  expect(settingsViewRejected).toHaveBeenCalledExactlyOnceWith(null);
});

test("oversized history stays in the live view while Chromium prepares to return", async () => {
  const settingsViewRejected = vi.fn();
  const { host, tab } = createTab({ settingsNavigation: () => false, settingsViewRejected });
  const url = "https://example.com/";
  const settings = "kvist://settings/";
  const previous = { url, title: "Previous", pageState: "a".repeat(2 * 1024 * 1024) };

  host.state.url = url;
  host.state.index = 1;
  host.emit("did-navigate", EVENT);
  host.state.url = settings;
  host.state.index = 0;
  host.webContents.navigationHistory.getAllEntries.mockReturnValue([
    { url: settings, title: "Settings" },
    previous,
  ]);
  host.webContents.navigationHistory.getEntryAtIndex.mockReturnValue(previous);
  host.emit("did-navigate", EVENT);
  await flush();
  host.emit("did-stop-loading", EVENT);
  await flush();
  expect(host.webContents.navigationHistory.goToIndex).toHaveBeenCalledExactlyOnceWith(1);
  expect(settingsViewRejected).not.toHaveBeenCalled();

  host.emit("did-start-navigation", EVENT, url, false, true);
  host.state.url = url;
  host.state.index = 1;
  host.emit("did-navigate", EVENT);
  host.emit("did-stop-loading", EVENT);
  await flush();
  expect(settingsViewRejected).not.toHaveBeenCalled();
  expect(tab.snapshot().url).toBe(url);
});

test.each([false, true])(
  "a silent Settings return times out only if the tab scope is open (%s)",
  async (retire) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const settingsViewRejected = vi.fn();
    const { host, scope } = createTab({ settingsNavigation: () => false, settingsViewRejected });
    const url = "https://example.com/";

    try {
      host.state.url = url;
      host.state.index = 1;
      host.emit("did-navigate", EVENT);
      host.state.url = "kvist://settings/";
      host.state.index = 0;
      host.webContents.navigationHistory.getEntryAtIndex.mockReturnValue({ url });
      host.emit("did-navigate", EVENT);
      await flush();
      expect(host.webContents.navigationHistory.goToIndex).toHaveBeenCalledExactlyOnceWith(1);
      expect(settingsViewRejected).not.toHaveBeenCalled();

      if (retire) Effect.runSync(Scope.close(scope, Exit.void));
      await vi.advanceTimersByTimeAsync(5000);
      await flush();

      if (retire) expect(settingsViewRejected).not.toHaveBeenCalled();
      else expect(settingsViewRejected).toHaveBeenCalledExactlyOnceWith(null);
    } finally {
      Effect.runSync(Scope.close(scope, Exit.void));
      vi.useRealTimers();
    }
  },
);

test("a newer commit can clear a Settings conflict before replacing the view", async () => {
  const settingsViewRejected = vi.fn();
  const { host, tab } = createTab({ settingsNavigation: () => false, settingsViewRejected });
  host.state.url = "https://example.com/";
  host.emit("did-navigate", EVENT);
  host.state.url = "kvist://settings/";
  host.emit("did-navigate", EVENT);
  host.emit("did-start-navigation", EVENT, "https://next.example/", false, true);
  await flush();
  expect(settingsViewRejected).not.toHaveBeenCalled();

  host.state.url = "https://next.example/";
  host.emit("did-navigate", EVENT);
  await flush();
  expect(settingsViewRejected).not.toHaveBeenCalled();
  expect(tab.snapshot().url).toBe("https://next.example/");
});

test("a Settings document qualifies only after an admitted commit and while open", () => {
  const settingsNavigation = vi.fn(() => false);
  const { host, tab } = createTab({ settingsNavigation });

  tab.navigate("kvist://settings/");
  expect(tab.hasSettingsDocument).toBe(false);
  host.emit("did-navigate", EVENT);
  expect(tab.hasSettingsDocument).toBe(false);

  settingsNavigation.mockReturnValue(true);
  host.emit("did-navigate", EVENT);
  expect(tab.hasSettingsDocument).toBe(true);
  tab.close();
  expect(tab.hasSettingsDocument).toBe(false);
});

test("leaving or closing settings ends its preview once", () => {
  const leftSettings = vi.fn();
  const { tab, host } = createTab({ leftSettings });

  host.state.url = "kvist://settings";
  host.emit("did-navigate", EVENT);
  host.state.url = "https://next.example";
  host.emit("did-navigate", EVENT);
  tab.close();

  expect(leftSettings).toHaveBeenCalledTimes(1);
});

test("reloading Settings retires the previous document's preview", () => {
  const leftSettings = vi.fn();
  const { tab, host } = createTab({ leftSettings });

  host.state.url = "kvist://settings/";
  host.emit("did-navigate", EVENT);
  host.emit("did-navigate", EVENT);

  expect(leftSettings).toHaveBeenCalledOnce();
  expect(tab.hasSettingsDocument).toBe(true);
});

test("an error document replacing settings ends the settings preview", () => {
  const leftSettings = vi.fn();
  const { host } = createTab({ leftSettings });

  host.state.url = "kvist://settings";
  host.emit("did-navigate", EVENT);
  host.state.url = formatErrorPageUrl({
    code: 1,
    description: "crash",
    url: "kvist://settings",
  });
  host.emit("did-navigate", EVENT);

  expect(leftSettings).toHaveBeenCalledOnce();
});

test("a duplicate settings tab can close without ending the owner's preview", () => {
  const leftSettings = vi.fn();
  const { tab, host } = createTab({ leftSettings });

  host.state.url = "kvist://settings";
  host.emit("did-navigate", EVENT);
  tab.suppressSettingsLeave();
  tab.close();

  expect(leftSettings).not.toHaveBeenCalled();
});

test("a closed tab does not reach through the view for its page", () => {
  const { tab, host } = createTab();
  host.state.canGoBack = true;
  tab.close();

  const before = host.state.webContentsReads;
  expect(tab.snapshot()).toMatchObject({ canGoBack: false, canGoForward: false });
  expect(tab.shouldDiscardAfterDownload).toBe(false);
  expect(tab.isFocused()).toBe(false);
  expect(tab.contents).toBe(host.webContents);
  // Reaching through a view for a destroyed webContents hangs the process, so
  // the reference taken at construction is the only one there ever is.
  expect(host.state.webContentsReads).toBe(before);
});

test("a closed tab reaches through to nothing", () => {
  const { tab, host } = createTab();
  tab.close();

  tab.navigate("https://b.example");
  tab.find("needle");
  tab.showHints();
  tab.scroll("down");
  tab.focus();
  tab.click({ x: 1, y: 2 });
  tab.reload();

  expect(host.loaded).toEqual([]);
  expect(host.sent).toEqual([]);
  expect(host.finds).toEqual([]);
  expect(host.calls.focus).toBe(0);
});

test("the context menu carries the styling of the moment", () => {
  const copyText = vi.fn<(text: string) => void>();
  const { tab, host } = createTab({ copyText, menuCss: () => ".kv-menu { color: red }" });

  host.emit("context-menu", EVENT, menuParams({ x: 10, y: 20, linkURL: "https://link.example" }));

  const menu = host.sent.at(-1)!;
  expect(menu.channel).toBe("contextMenu");
  expect(menu.payload).toMatchObject({ x: 10, y: 20, css: ".kv-menu { color: red }" });

  tab.pickContextMenu("link.copy");
  expect(copyText).toHaveBeenCalledWith("https://link.example");
});

test("a pick after the menu is gone does nothing", () => {
  const copyText = vi.fn<(text: string) => void>();
  const { tab, host } = createTab({ copyText });

  host.emit("context-menu", EVENT, menuParams({ linkURL: "https://link.example" }));
  host.emit("did-navigate", EVENT);

  tab.pickContextMenu("link.copy");
  expect(copyText).not.toHaveBeenCalled();
  // The document is gone, so no hide is sent to it either.
  expect(host.sent.filter(({ channel }) => channel === "contextMenu")).toHaveLength(1);
});

test("opening a link in a new tab attributes it to this tab's own current page", () => {
  const openRequest = vi.fn<(url: string, background: boolean, origin: string | null) => void>();
  const { tab, host } = createTab({ openRequest });
  host.state.url = "https://page.example";

  host.emit("context-menu", EVENT, menuParams({ linkURL: "https://link.example" }));
  tab.pickContextMenu("link.open-in-new-tab");

  expect(openRequest).toHaveBeenCalledWith("https://link.example", true, "https://page.example");
});

test("keys reach the mode machine, and a consumed key is swallowed", () => {
  const key = vi.fn(() => true);
  const { host } = createTab({ key });
  const event = { preventDefault: vi.fn() };

  host.emit("before-input-event", event, {
    type: "keyDown",
    key: "j",
    code: "KeyJ",
    control: false,
    alt: false,
    meta: false,
    shift: false,
  });

  expect(key).toHaveBeenCalledWith(
    { key: "j", code: "KeyJ", control: false, alt: false, meta: false, shift: false },
    "page",
  );
  expect(event.preventDefault).toHaveBeenCalled();
});

test("a keyUp is not a keystroke", () => {
  const key = vi.fn(() => true);
  const { host } = createTab({ key });
  const event = { preventDefault: vi.fn() };

  host.emit("before-input-event", event, { type: "keyUp", key: "j" });

  expect(key).not.toHaveBeenCalled();
  expect(event.preventDefault).not.toHaveBeenCalled();
});

test("the strip shows the URL that failed, not the error page's own address", () => {
  const { tab, host } = createTab();

  host.emit("did-fail-load", EVENT, -105, "ERR_NAME_NOT_RESOLVED", "https://gone.example", true);
  host.emit("did-navigate", EVENT);

  expect(tab.snapshot().url).toBe("https://gone.example");
});

test("a history-API navigation is reported so URL-keyed rules can be reapplied", () => {
  const inPageNavigation = vi.fn();
  const { host } = createTab({ inPageNavigation });

  host.state.url = "https://a.example/two";
  host.emit("did-navigate-in-page", EVENT, "https://a.example/two", true);

  expect(inPageNavigation).toHaveBeenCalledWith(expect.anything(), "https://a.example/two");
});

test("a committed navigation is reported with the URL it landed on", () => {
  const navigated = vi.fn();
  const { host } = createTab({ navigated });

  host.state.url = "https://b.example/page";
  host.emit("did-navigate", EVENT);

  expect(navigated).toHaveBeenCalledWith(expect.anything(), "https://b.example/page", 1);
});

test("each committed load is numbered, and a title names the load it belongs to", () => {
  const navigated = vi.fn();
  const titled = vi.fn();
  const { host } = createTab({ navigated, titled });

  host.emit("did-navigate", EVENT);
  host.emit("page-title-updated", EVENT, "First");
  host.emit("did-navigate", EVENT);
  host.emit("page-title-updated", EVENT, "Second");

  expect(navigated.mock.calls.map((call) => call[2])).toEqual([1, 2]);
  expect(titled.mock.calls).toEqual([
    [1, "First"],
    [2, "Second"],
  ]);
});

test("a title after an in-page route change is not reported, even back on the loaded URL", () => {
  const titled = vi.fn();
  const { host } = createTab({ titled });

  host.state.url = "https://b.example/page";
  host.emit("did-navigate", EVENT);
  host.state.url = "https://b.example/route";
  host.emit("did-navigate-in-page", EVENT, "https://b.example/route", true);
  host.emit("page-title-updated", EVENT, "Route");
  host.state.url = "https://b.example/page";
  host.emit("did-navigate-in-page", EVENT, "https://b.example/page", true);
  host.emit("page-title-updated", EVENT, "Back");

  expect(titled).not.toHaveBeenCalled();
});

test("an in-page update that keeps the loaded URL still reports titles", () => {
  const titled = vi.fn();
  const { host } = createTab({ titled });

  host.state.url = "https://b.example/page";
  host.emit("did-navigate", EVENT);
  host.emit("did-navigate-in-page", EVENT, "https://b.example/page", true);
  host.emit("page-title-updated", EVENT, "Page");

  expect(titled).toHaveBeenCalledWith(1, "Page");
});

test("an error page is reported as the wrapper it is, not the site that failed", () => {
  const navigated = vi.fn();
  const { host } = createTab({ navigated });

  host.emit("did-fail-load", EVENT, -105, "ERR_NAME_NOT_RESOLVED", "https://gone.example", true);
  host.emit("did-navigate", EVENT);

  // The strip shows the failed site, but a site's styles must not be injected
  // into our own error page.
  expect(navigated).toHaveBeenCalledWith(expect.anything(), host.loaded[0], 1);
  expect(errorPageTarget(host.loaded[0]!)?.url).toBe("https://gone.example");
});

test("a link click with a scheme the desktop owns is handed off, with its scheme and the page's origin", () => {
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { host } = createTab({ externalRequest });
  host.state.url = "https://example.com/signin";

  const details = {
    url: "mailto:foo@bar.com",
    isMainFrame: true,
    preventDefault: vi.fn(),
  };

  host.emit("will-navigate", details);

  expect(details.preventDefault).toHaveBeenCalled();
  expect(externalRequest).toHaveBeenCalledWith(
    "mailto:foo@bar.com",
    "mailto",
    "https://example.com",
    false,
  );
  // The tab never starts navigating.
  expect(host.loaded).toEqual([]);
});

test("a non-http(s) page asking is not attributed to an origin, but is still a page asking", () => {
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { host } = createTab({ externalRequest });
  host.state.url = "kvist://newtab/";

  host.emit("will-navigate", {
    url: "mailto:foo@bar.com",
    isMainFrame: true,
    preventDefault: vi.fn(),
  });

  // origin is null (unattributable), but selfInitiated is still false: a
  // page asked, even if it cannot be named. Conflating the two would let an
  // allow granted for the user's own typing silently cover this too.
  expect(externalRequest).toHaveBeenCalledWith("mailto:foo@bar.com", "mailto", null, false);
});

test("a link click with a scheme this browser loads itself navigates as usual", () => {
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { host } = createTab({ externalRequest });

  const details = {
    url: "https://example.com/page",
    isMainFrame: true,
    preventDefault: vi.fn(),
  };

  host.emit("will-navigate", details);

  expect(details.preventDefault).not.toHaveBeenCalled();
  expect(externalRequest).not.toHaveBeenCalled();
});

test("a sub-frame navigation is not handed off, even for a scheme the desktop owns", () => {
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { host } = createTab({ externalRequest });

  host.emit("will-navigate", {
    url: "mailto:foo@bar.com",
    isMainFrame: false,
    preventDefault: vi.fn(),
  });

  expect(externalRequest).not.toHaveBeenCalled();
});

test("navigate() hands off a scheme the desktop owns instead of loading it, with no origin", () => {
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { tab, host } = createTab({ externalRequest });

  tab.navigate("mailto:foo@bar.com");

  // Typed directly (or the omnibox reusing the tab), not a page redirecting
  // it — there is no asker to attribute this to.
  expect(externalRequest).toHaveBeenCalledWith("mailto:foo@bar.com", "mailto", null, true);
  expect(host.loaded).toEqual([]);
});

test("navigate() does not treat a typed host:port as a scheme to hand off", () => {
  // resolveUrl passes "localhost:3000" through unchanged (its HAS_SCHEME
  // regex treats the colon as a scheme marker), so without this guard a
  // dev server address in the omnibox would offer to hand itself to the OS.
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { tab, host } = createTab({ externalRequest });

  tab.navigate("localhost:3000");

  expect(externalRequest).not.toHaveBeenCalled();
  expect(host.loaded).toEqual(["localhost:3000"]);
});

test("navigate() still hands off tel: with a short, digits-only number", () => {
  // A digits-only path alone is not enough to look like a host:port — tel:
  // and sms: numbers (including short emergency ones) are digits-only too,
  // and must still reach the external-protocol prompt.
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { tab, host } = createTab({ externalRequest });

  tab.navigate("tel:123");

  expect(externalRequest).toHaveBeenCalledWith("tel:123", "tel", null, true);
  expect(host.loaded).toEqual([]);
});

test("navigate() still loads a regular URL", () => {
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { tab, host } = createTab({ externalRequest });

  tab.navigate("https://example.com/page");

  expect(host.loaded).toEqual(["https://example.com/page"]);
  expect(externalRequest).not.toHaveBeenCalled();
});

test("a closed tab never reports an external handoff", () => {
  const externalRequest =
    vi.fn<(url: string, scheme: string, origin: string | null, selfInitiated: boolean) => void>();

  const { tab } = createTab({ externalRequest });

  tab.close();
  tab.navigate("mailto:foo@bar.com");

  expect(externalRequest).not.toHaveBeenCalled();
});

test("setZoomLevel passes through and reflects the clamped result", async () => {
  const { tab, host } = createTab();
  host.state.url = "https://example.com";

  const applied = tab.setZoomLevel(2);
  expect(applied).toBe(2);
  expect(tab.snapshot().zoomLevel).toBe(2);
  expect(host.getZoomHistory()).toEqual([2]);

  // Beyond the upper edge — Chromium clamps; the tab mirrors that.
  expect(tab.setZoomLevel(99)).toBeCloseTo(5.7, 5);
});

test("setZoomLevel on a closed tab is a no-op", () => {
  const { tab, host } = createTab();
  tab.close();
  expect(tab.setZoomLevel(1)).toBeNull();
  expect(host.getZoomHistory()).toEqual([]);
});

test("a main-frame navigation re-applies the saved zoom for the new origin", async () => {
  const zoom = memoryZoom();
  zoom.set("https://example.com", 1.5);
  const { tab, host } = createTab({}, zoom);
  host.state.url = "https://example.com";
  host.emit("did-navigate", EVENT);

  expect(host.getZoomHistory()).toEqual([1.5]);
  expect(tab.snapshot().zoomLevel).toBe(1.5);
});

test("a navigation to an origin with no saved level leaves zoom alone", () => {
  const { tab, host } = createTab();
  host.state.url = "https://fresh.example";
  host.emit("did-navigate", EVENT);

  expect(host.getZoomHistory()).toEqual([]);
  expect(tab.snapshot().zoomLevel).toBe(0);
});

test("a navigation to an unzoomable origin does not call setZoomLevel", async () => {
  const { host } = createTab();
  host.state.url = "about:blank";
  host.emit("did-navigate", EVENT);

  expect(host.getZoomHistory()).toEqual([]);
});

test("zoom-changed reflects in the snapshot and is persisted", async () => {
  const zoom = memoryZoom();
  const { tab, host } = createTab({}, zoom);
  host.state.url = "https://example.com";

  // Simulate Chromium reporting the level that resulted from our setZoomLevel.
  host.emit("zoom-changed", EVENT, "in");
  // The host mock updated getZoomLevel to 0 by default; the real flow goes
  // getZoomLevel() -> mirror. Drive the mock to a non-default first.
  tab.setZoomLevel(2);
  host.emit("zoom-changed", EVENT, "in");

  expect(tab.snapshot().zoomLevel).toBe(2);
  expect(zoom.get("https://example.com")).toBe(2);
});

test("zoom-changed on an unzoomable origin is not persisted", () => {
  const zoom = memoryZoom();
  const { tab, host } = createTab({}, zoom);
  host.state.url = "about:blank";

  tab.setZoomLevel(1);
  host.emit("zoom-changed", EVENT, "in");

  expect(zoom.get("about:blank")).toBe(0);
});

test("an error page is reported as such until a real navigation starts", () => {
  const { tab, host } = createTab();
  expect(tab.showsErrorPage).toBe(false);

  host.emit("did-fail-load", EVENT, -105, "ERR_NAME_NOT_RESOLVED", "https://gone.example", true);
  expect(tab.showsErrorPage).toBe(true);

  // The error page's own load is a navigation to the wrapper — it must not
  // clear the flag.
  host.emit("did-start-navigation", EVENT, host.loaded[0]!, false, true);
  expect(tab.showsErrorPage).toBe(true);

  // Retrying the failed URL starts a real navigation, which does.
  host.emit("did-start-navigation", EVENT, "https://gone.example", false, true);
  expect(tab.showsErrorPage).toBe(false);
});

test("a Ctrl+wheel zoom on an error page is mirrored but never persisted", () => {
  const zoom = memoryZoom();
  const { tab, host } = createTab({}, zoom);
  host.state.url = "https://gone.example";
  host.emit("did-fail-load", EVENT, -105, "ERR_NAME_NOT_RESOLVED", "https://gone.example", true);

  host.setLiveZoom(2);
  host.emit("zoom-changed", EVENT, "in");

  expect(tab.snapshot().zoomLevel).toBe(2);
  // Not under the wrapper's origin, and not under the failed site's either.
  expect(zoom.get("kvist://error")).toBe(0);
  expect(zoom.get("https://gone.example")).toBe(0);
});

test("syncZoom re-reads the level the session applied while the tab was hidden", () => {
  const { tab, host } = createTab();
  tab.setZoomLevel(1);
  expect(tab.snapshot().zoomLevel).toBe(1);

  // A same-origin sibling's zoom propagates inside the session; no event
  // reaches the hidden tab, so its mirror is stale until re-read.
  host.setLiveZoom(3);
  expect(tab.snapshot().zoomLevel).toBe(1);

  tab.syncZoom();
  expect(tab.snapshot().zoomLevel).toBe(3);
});

test("syncZoom on a closed tab reaches for nothing", () => {
  const { tab, host } = createTab();
  tab.close();
  const before = host.state.webContentsReads;
  tab.syncZoom();
  expect(host.state.webContentsReads).toBe(before);
});

test("entering and leaving the page's own HTML fullscreen reports both edges", () => {
  const fullscreenChange = vi.fn();
  const { host } = createTab({ fullscreenChange });

  host.emit("enter-html-full-screen", EVENT);
  expect(fullscreenChange).toHaveBeenCalledWith(true);

  host.emit("leave-html-full-screen", EVENT);
  expect(fullscreenChange).toHaveBeenCalledWith(false);
});
