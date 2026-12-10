import { Schema } from "effect";
import {
  isIntegrated,
  isPalette,
  type Layout,
  type Placement,
  tabStripHoldsAddress,
} from "../../../shared/layout";
import { next, type Next } from "../../../shared/tea/program";
import type { Model as MainModel } from "../main/main.program";

/** How long the tab strip stays out after a tab opens, closes or is switched to. */
export const PEEK_AFTER_SHIFT = 2000;

/** A short grace after the pointer leaves, so crossing the edge does not flicker. */
export const PEEK_AFTER_LEAVE = 400;

/** What the chrome decides about showing elements; where they go is config. */
export interface Model {
  readonly tabsHovered: boolean;
  readonly tabsPeeking: boolean;
  /** Main asked for the omnibox. Cleared when the field is left. */
  readonly omniboxSummoned: boolean;
  /** The omnibox has focus, from a summon or a click. */
  readonly omniboxFocused: boolean;
}

export const init: Model = {
  tabsHovered: false,
  tabsPeeking: false,
  omniboxSummoned: false,
  omniboxFocused: false,
};

export const Msg = Schema.TaggedUnion({
  TabStripHovered: {},
  TabStripLeft: {},
  /** The active tab or the set of tabs changed. */
  TabsShifted: {},
  TabStripPeekEnded: {},
  OmniboxSummoned: {},
  OmniboxFocused: {},
  /** Focus left the omnibox, or the omnibox went away while it had focus. */
  OmniboxDismissed: {},
});

export type Msg = typeof Msg.Type;

export const Cmd = Schema.TaggedUnion({
  /** Keyed: a newer peek restarts the wait. */
  PeekTabStrip: { millis: Schema.Number },
});

export type Cmd = typeof Cmd.Type;

const peek = (model: Model, millis: number): Next<Model, never, Cmd> =>
  next({ ...model, tabsPeeking: true }, [Cmd.cases.PeekTabStrip.make({ millis })]);

export function update(msg: Msg, model: Model): Next<Model, never, Cmd> {
  return Msg.match(msg, {
    TabStripHovered: () => next({ ...model, tabsHovered: true }),
    TabStripLeft: () => peek({ ...model, tabsHovered: false }, PEEK_AFTER_LEAVE),
    TabsShifted: () => peek(model, PEEK_AFTER_SHIFT),
    TabStripPeekEnded: () => next({ ...model, tabsPeeking: false }),
    OmniboxSummoned: () => next({ ...model, omniboxSummoned: true }),
    OmniboxFocused: () => next({ ...model, omniboxFocused: true }),
    OmniboxDismissed: () => next({ ...model, omniboxSummoned: false, omniboxFocused: false }),
  });
}

/** Tucked is the thin edge an auto-hidden strip leaves to hover over. */
export type TabStripState = "shown" | "tucked" | "gone";

/** A URL field in the strip holds it out while summoned or focused, past pointer leave and peeks. */
const editingIntegrated = (model: Model, layout: Layout): boolean =>
  isIntegrated(layout) && (model.omniboxSummoned || model.omniboxFocused);

export function tabStrip(model: Model, layout: Layout): TabStripState {
  const placement = layout.tabs;

  if (!placement.visible) return "gone";

  if (!placement.autohide) return "shown";

  return model.tabsHovered || model.tabsPeeking || editingIntegrated(model, layout)
    ? "shown"
    : "tucked";
}

/**
 * Main asked for the omnibox and it has not taken focus yet. Only then does
 * a field that mounts focus itself: a hover, a peek or startup must not.
 */
export const omniboxSummonPending = (model: Model): boolean =>
  model.omniboxSummoned && !model.omniboxFocused;

export const omniboxShown = (model: Model, placement: Placement): boolean =>
  placement.visible || model.omniboxSummoned;

/** Find outlives its prompt so n and N keep their matches lit, unless the layout hides it. */
export const findShown = (main: MainModel, placement: Placement): boolean =>
  main.mode === "find" || (placement.visible && main.findResult !== null);

export type StatusLine = "command" | "prompt" | "message" | "location";

/**
 * The command line, a prompt or a message, in that order. A hidden row
 * still shows errors, or a failed command would say nothing. The palette
 * replaces the command line. An idle row shows the URL the tab strip lacks.
 */
export function statusLine(main: MainModel, layout: Layout): StatusLine | null {
  const palette = isPalette(layout);
  const { visible } = layout.status;

  if (main.mode === "command" && !palette) return "command";

  if (main.prompt !== null) return "prompt";

  if (main.message !== null && (visible || main.message.level === "error")) return "message";

  return palette && visible && !tabStripHoldsAddress(layout) ? "location" : null;
}

export const tabStripShowsMode = (layout: Layout, model: Model): boolean =>
  isIntegrated(layout)
    ? omniboxShown(model, layout.omnibox)
    : layout.status.visible && tabStripHoldsAddress(layout);
