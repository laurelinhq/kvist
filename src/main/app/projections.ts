import { Effect, Queue } from "effect";
import type { Model } from "./program";
import { activeFind, layout, tabPatches } from "../features/tabs/tabs.program";
import { head } from "../features/prompts/prompts.program";
import { trafficLights } from "../features/window/window.program";
import type { ChromeSenders } from "../links";
import { DEFAULT_CONFIG } from "../../shared/config";
import { paletteSize } from "../../shared/layout";

export const throttleDownloads = (publish: ChromeSenders["downloads"]) =>
  Effect.gen(function* () {
    const queue = yield* Effect.acquireRelease(
      Queue.sliding<Model["downloads"]["items"]>(1),
      Queue.shutdown,
    );

    yield* Queue.take(queue).pipe(
      Effect.tap((items) => Effect.sync(() => publish(items))),
      Effect.andThen(Effect.sleep("100 millis")),
      Effect.forever,
      Effect.forkScoped,
    );

    return (items: Model["downloads"]["items"]) => Queue.offerUnsafe(queue, items);
  });

/** How much browsing a crash may cost. */
const SAVE_DELAY = "3 seconds";

/**
 * Saves a while after the first change, not the last: a page that keeps
 * changing its address must not put the save off for ever. Not a Cmd, so
 * `settle` does not wait for it.
 */
export const delaySaves = (save: () => void) =>
  Effect.gen(function* () {
    const changes = yield* Effect.acquireRelease(Queue.sliding<void>(1), Queue.shutdown);

    yield* Queue.take(changes).pipe(
      Effect.andThen(Effect.sleep(SAVE_DELAY)),
      // The save about to run covers every change made during the wait.
      Effect.andThen(Queue.clear(changes)),
      Effect.andThen(Effect.sync(save)),
      Effect.forever,
      Effect.forkScoped,
    );

    return () => void Queue.offerUnsafe(changes, undefined);
  });

/** Titles do not count: a page that ticks its title would never let the disk rest. */
function addressesChanged(before: Model["tabs"], after: Model["tabs"]): boolean {
  if (before.order !== after.order || before.activeId !== after.activeId) return true;

  if (before.snapshots === after.snapshots) return false;

  return after.order.some((id) => before.snapshots.get(id)?.url !== after.snapshots.get(id)?.url);
}

interface Views {
  readonly chrome: ChromeSenders;
  readonly downloads: ChromeSenders["downloads"];
  readonly reconcile: (view: ReturnType<typeof layout>) => void;
  readonly lights: (view: ReturnType<typeof trafficLights>) => void;
  readonly refresh: () => void;
  readonly config: (config: NonNullable<Model["config"]["current"]>) => void;
  readonly completion: (value: Model["completion"]) => void;
  readonly palette: (model: Model) => void;
  readonly setup: (model: Model) => void;
  /** What a relaunch would restore has changed. */
  readonly session: () => void;
}

export const openingSize = (model: Model) =>
  paletteSize((model.config.current ?? DEFAULT_CONFIG).settings.layout);

const fullscreen = (tabs: Model["tabs"]) =>
  tabs.fullscreenId !== null && tabs.fullscreenId === tabs.activeId;

export const projectWindow =
  (views: Views) =>
  (model: Model, previous?: Model): void => {
    const { chrome } = views;
    const { tabs, window, setup, palette } = model;
    const old = previous?.tabs;

    if (old && old !== tabs) {
      const patches = tabPatches(old, tabs);

      if (patches.length > 0) chrome.patches(patches);
    }

    if (!old || tabs.activeId !== old.activeId || tabs.finds !== old.finds) {
      const find = activeFind(tabs);

      if (!old || find !== activeFind(old)) chrome.findResult(find);
    }

    const full = fullscreen(tabs);

    const resized =
      !old ||
      full !== fullscreen(old) ||
      (full ? tabs.windowRect !== old.windowRect : tabs.contentRect !== old.contentRect);

    if (resized || tabs.activeId !== old.activeId || tabs.contentRadius !== old.contentRadius)
      views.reconcile(layout(tabs));

    const fullscreenChanged = tabs.windowFullscreen !== old?.windowFullscreen;

    if (fullscreenChanged || window.maximized !== previous?.window.maximized)
      chrome.windowState({
        platform: process.platform,
        maximized: window.maximized,
        fullscreen: tabs.windowFullscreen,
      });

    if (
      process.platform === "darwin" &&
      (fullscreenChanged || window.controls !== previous?.window.controls)
    )
      views.lights(trafficLights(window, tabs.windowFullscreen));

    if (model.completion !== previous?.completion) views.completion(model.completion);

    if (model.downloads.items !== previous?.downloads.items) views.downloads(model.downloads.items);

    if (model.messages.current !== previous?.messages.current)
      chrome.message(model.messages.current);

    if (model.vim.mode !== previous?.vim.mode) chrome.mode(model.vim.mode);

    if (!previous || model.prompts.queue[0] !== previous.prompts.queue[0])
      chrome.prompt(head(model.prompts));

    if (
      !previous ||
      palette.open !== previous.palette.open ||
      (palette.open &&
        (resized ||
          palette.seq !== previous.palette.seq ||
          (model.config.current !== previous.config.current &&
            openingSize(model) !== openingSize(previous))))
    )
      views.palette(model);

    if (
      !previous ||
      setup.open !== previous.setup.open ||
      (setup.open &&
        (resized ||
          setup.seq !== previous.setup.seq ||
          setup.options !== previous.setup.options ||
          setup.saving !== previous.setup.saving ||
          setup.error !== previous.setup.error))
    )
      views.setup(model);

    // Changes made while the question waited were not saved, so its answer counts as one.
    if (
      previous &&
      (addressesChanged(previous.tabs, tabs) || model.session.phase !== previous.session.phase)
    )
      views.session();

    if (model.library.bookmarked !== previous?.library.bookmarked) views.refresh();

    if (model.config.current && model.config.current !== previous?.config.current)
      views.config(model.config.current);
  };
