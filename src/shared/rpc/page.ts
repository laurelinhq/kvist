import { Schema } from "effect";
import { Point, ScrollCommand } from "../schema/browser";
import { ContextMenuState } from "../schema/context-menu";

/** What main tells a tab. Hints, scrolling and the context menu all live in the page. */
export const PageEvent = Schema.TaggedUnion({
  /** Blur whatever the page has focused, so normal mode regains the keyboard. */
  BlurRequested: {},
  TabUnloadCheckRequested: { request: Schema.Int },
  ScrollRequested: { command: ScrollCommand },
  HintsShown: {},
  HintKeyPressed: { key: Schema.String },
  HintsHidden: {},
  /** Rendered in the page, because the tab's view paints over the chrome. */
  ContextMenuChanged: { menu: Schema.NullOr(ContextMenuState) },
});

export type PageEvent = typeof PageEvent.Type;

export const PageIntent = Schema.TaggedUnion({
  /** Whether the focused element accepts typing. */
  EditableChanged: { editable: Schema.Boolean },
  EditsChanged: { dirty: Schema.Boolean },
  TabUnloadChecked: { request: Schema.Int, clean: Schema.Boolean },
  PageBatchApplied: { batch: Schema.Int },
  /**
   * Where the page wants a real click. A scripted `.click()` has no user
   * activation, so Chromium would mark the history entry skippable.
   */
  HintClicked: { point: Point, session: Schema.Int },
  HintsEnded: { session: Schema.Int },
  /** The picked item id, or null when the menu was dismissed without one. */
  ContextMenuPicked: { id: Schema.NullOr(Schema.String), session: Schema.Int },
});

export type PageIntent = typeof PageIntent.Type;

export type PageFeature = "hints" | "menu";

export interface PageCommand {
  readonly event: PageEvent;
  readonly session?: number;
}

export interface PageBatch {
  readonly commands: ReadonlyArray<PageCommand>;
  readonly batch?: number;
}

export type PageReceiver = (command: PageCommand) => void;

export type PageReporter = (intent: PageIntent) => void;

export type PageHandler = PageReceiver & {
  state?: () => { readonly labels: ReadonlyArray<string>; readonly typed: string } | null;
};

export const PageConnect = Schema.Int;
export const PageReport = Schema.Struct({ document: Schema.Int, intent: PageIntent });
