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

    if (model.library.bookmarked !== previous?.library.bookmarked) views.refresh();

    if (model.config.current && model.config.current !== previous?.config.current)
      views.config(model.config.current);
  };
