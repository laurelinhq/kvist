import { Schema, Struct } from "effect";
import { ChromeIntent } from "../../../shared/rpc/chrome";
import {
  BrowserState,
  FindResult,
  Message,
  Mode,
  TabPatch,
  WindowState,
} from "../../../shared/schema/browser";
import type { TabState } from "../../../shared/schema/browser";
import { PromptWire } from "../../../shared/schema/prompts";
import { next, type Next } from "../../../shared/tea/program";
import { Msg as LayoutMsg } from "../layout/layout.program";
import { type Cmd as LinkCmd, send } from "../link/link.program";

/** What main last said: nothing here is decided by the chrome. */
export interface Model {
  readonly browser: BrowserState;
  readonly mode: Mode;
  readonly message: Message | null;
  readonly prompt: PromptWire | null;
  readonly findResult: FindResult | null;
  readonly window: WindowState;
}

export const init: Model = {
  browser: { tabs: [], activeId: null },
  mode: "normal",
  message: null,
  prompt: null,
  findResult: null,
  window: { platform: "", maximized: false, fullscreen: false },
};

export const Msg = Schema.TaggedUnion({
  StateChanged: { state: BrowserState },
  TabsPatched: { patches: Schema.Array(TabPatch) },
  ModeChanged: { mode: Mode },
  MessageChanged: { message: Schema.NullOr(Message) },
  PromptChanged: { prompt: Schema.NullOr(PromptWire) },
  FindResultChanged: { result: Schema.NullOr(FindResult) },
  WindowStateChanged: { window: WindowState },
  /** The find line closed: stop now rather than wait for main to say so. */
  FindStopped: {},
  /** Clicking a prompt button, or outside the prompt. The id goes with it so a stale answer settles nothing. */
  PromptButtonClicked: { allow: Schema.Boolean },
});

export type Msg = typeof Msg.Type;

const I = ChromeIntent.cases;

const tabsShifted = (before: BrowserState, after: BrowserState): boolean =>
  before.activeId !== after.activeId ||
  before.tabs.length !== after.tabs.length ||
  before.tabs.some((tab, index) => tab.id !== after.tabs[index]?.id);

function applyPatches(
  model: Model,
  patches: ReadonlyArray<TabPatch>,
): Next<Model, LayoutMsg, LinkCmd> {
  const { browser } = model;
  let activeId = browser.activeId;
  let tabs: TabState[] | undefined;
  let shifted = false;

  for (const patch of patches) {
    if (TabPatch.guards.ActiveChanged(patch)) {
      activeId = patch.activeId;
      continue;
    }

    tabs ??= browser.tabs.slice();

    if (TabPatch.guards.TabAdded(patch)) {
      tabs.splice(patch.index, 0, patch.tab);
      shifted = true;
      continue;
    }

    const index = tabs.findIndex((tab) => tab.id === patch.id);

    if (index < 0) continue;

    if (TabPatch.guards.TabRemoved(patch)) {
      tabs.splice(index, 1);
      shifted = true;
      continue;
    }

    const changed = { ...tabs[index]!, ...patch.fields };
    tabs[index] = changed.dormant === false ? Struct.omit(changed, ["dormant"]) : changed;
  }

  if (tabs === undefined && activeId === browser.activeId) return next(model);

  return next(
    { ...model, browser: { tabs: tabs ?? browser.tabs, activeId } },
    [],
    shifted || activeId !== browser.activeId ? [LayoutMsg.cases.TabsShifted.make({})] : [],
  );
}

export function update(msg: Msg, model: Model): Next<Model, LayoutMsg, LinkCmd> {
  return Msg.match(msg, {
    StateChanged: ({ state }) =>
      next(
        { ...model, browser: state },
        [],
        tabsShifted(model.browser, state) ? [LayoutMsg.cases.TabsShifted.make({})] : [],
      ),
    TabsPatched: ({ patches }) => applyPatches(model, patches),
    ModeChanged: ({ mode }) => next({ ...model, mode }),
    MessageChanged: ({ message }) => next({ ...model, message }),
    PromptChanged: ({ prompt }) => next({ ...model, prompt }),
    FindResultChanged: ({ result }) => next({ ...model, findResult: result }),
    WindowStateChanged: ({ window }) => next({ ...model, window }),
    // A no-op keeps the slice as it was, so nothing downstream reruns. The
    // intent still goes, or an emptied prompt would leave the page's find open.
    FindStopped: () =>
      next(model.findResult === null ? model : { ...model, findResult: null }, [
        send(I.FindStopped.make({})),
      ]),
    PromptButtonClicked: ({ allow }) =>
      model.prompt === null
        ? next(model)
        : next(model, [send(I.PromptAnswered.make({ id: model.prompt.id, allow }))]),
  });
}

export const activeTab = (model: Model): TabState | undefined =>
  model.browser.tabs.find((tab) => tab.id === model.browser.activeId);
