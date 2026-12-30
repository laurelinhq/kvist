import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import {
  BrowserState,
  FindResult,
  Message,
  Mode,
  Rect,
  TabId,
  TabPatch,
  WindowControl,
  WindowState,
} from "../schema/browser";
import {
  CompletionCandidate,
  CompletionGeometry,
  CompletionInset,
  CompletionReach,
  OmniboxSuggestion,
} from "../schema/completion";
import { SetupDraft, SetupOptions } from "../schema/setup";
import { ChildRequest, Surface } from "../schema/surface";
import { Bookmark } from "../schema/bookmarks";
import { UserConfig } from "../schema/config";
import { DownloadState } from "../schema/downloads";
import { PromptWire } from "../schema/prompts";

/** `#rrggbb`: the one colour format both CSS and `setBackgroundColor` read the same way. */
const HexColor = Schema.String.check(
  Schema.makeFilter((color: string) => /^#[0-9a-f]{6}$/.test(color)),
);

/** What main tells the chrome. State-like events are replayed to a new subscriber. */
export const ChromeEvent = Schema.TaggedUnion({
  PaletteOpened: { text: Schema.String, seq: Schema.Int, size: Schema.UndefinedOr(Schema.String) },
  PaletteClosed: {},
  SetupOpened: { seq: Schema.Int, options: SetupOptions, draft: Schema.NullOr(SetupDraft) },
  SetupStatus: { saving: Schema.Boolean, error: Schema.UndefinedOr(Schema.String) },
  SetupClosed: {},
  ChildRequested: { request: ChildRequest },
  ChildLoaded: { request: ChildRequest },
  ChildRetired: { request: ChildRequest },
  StateChanged: { state: BrowserState },
  TabsPatched: { patches: Schema.Array(TabPatch) },
  ConfigChanged: { config: UserConfig },
  ModeChanged: { mode: Mode },
  /** The chrome focuses its own omnibox input; main only moves window focus. */
  OmniboxFocusRequested: {},
  FindResultChanged: { result: Schema.NullOr(FindResult) },
  DownloadsChanged: { downloads: Schema.Array(DownloadState) },
  /** `:downloads` pinning the panel open, or letting it go again. */
  DownloadsToggled: {},
  MessageChanged: { message: Schema.NullOr(Message) },
  PromptChanged: { prompt: Schema.NullOr(PromptWire) },
  CompletionInsetChanged: { inset: Schema.NullOr(CompletionInset) },
  /** `:bookmarks`: open the panel with an empty filter. Main has already focused the chrome. */
  BookmarksOpenRequested: {},
  /** A bookmark was added or removed anywhere; an open panel asks for its rows again. */
  BookmarksChanged: {},
  WindowStateChanged: { window: WindowState },
});

export type ChromeEvent = typeof ChromeEvent.Type;

/** What the chrome asks of main. */
export const ChromeIntent = Schema.TaggedUnion({
  PaletteSubmitted: { text: Schema.String },
  PalettePicked: { candidate: CompletionCandidate },
  PaletteCommand: { line: Schema.String },
  PaletteDismissed: {},
  SetupChoicesChanged: SetupDraft.fields,
  SetupFinished: SetupDraft.fields,
  SetupSkipped: {},
  SetupCancelled: {},
  ChromeConnected: {},
  ChildPrepared: { surface: Surface, id: Schema.Int, ready: Schema.Boolean },
  /** `radius` rounds the page's corners, so it fits a rounded frame. */
  ContentRectMeasured: { rect: Rect, radius: Schema.Number },
  /** What the chrome painted, so a resize shows the theme's colour before the next frame. */
  ChromeBackgroundMeasured: { color: HexColor },
  /** A typed `:` line; it ends in normal mode. */
  CommandEntered: { line: Schema.String },
  ModeRequested: { mode: Mode },
  /** The tab strip's address was pressed. Main runs `focus.omnibox` as its key would, mode included. */
  AddressEditRequested: {},
  TabRequested: { url: Schema.UndefinedOr(Schema.String) },
  TabCloseRequested: { id: TabId },
  TabActivated: { id: TabId },
  NavigationRequested: { url: Schema.String },
  BackRequested: {},
  ForwardRequested: {},
  ReloadRequested: {},
  DevToolsToggled: {},
  /** Restarts the search from the top; an empty query stops it. */
  FindRequested: { query: Schema.String },
  FindStopped: {},
  DownloadCancelRequested: { id: Schema.Int },
  BookmarkRemoveRequested: { id: Schema.Int },
  /** An answer for the prompt with this id; anything else is stale and ignored. */
  PromptAnswered: { id: Schema.Int, allow: Schema.Boolean },
  CompletionOverlayChanged: { state: Schema.NullOr(CompletionGeometry) },
  CompletionMeasured: { height: Schema.Finite, reach: CompletionReach },
  ChromeFocusRequested: {},
  /** The slot kept for the window's buttons, or null when the chrome shows none. */
  WindowControlsMeasured: { rect: Schema.NullOr(Rect) },
  WindowControlPressed: { control: WindowControl },
});

export type ChromeIntent = typeof ChromeIntent.Type;

export function chromeRpcs(production: boolean) {
  function reply<A>(schema: Schema.Codec<A, A>): Schema.Codec<A, A> {
    if (!production) return schema;

    // Only main produces these replies. Structured clone preserves explicit undefined fields.
    return Schema.Any;
  }

  return RpcGroup.make(
    Rpc.make("Subscribe", { success: reply(ChromeEvent), stream: true }),
    Rpc.make("Dispatch", { payload: ChromeIntent }),
    Rpc.make("OmniboxSuggestions", {
      payload: { query: Schema.String, source: Schema.Literals(["omnibox", "palette"]) },
      success: reply(Schema.Array(OmniboxSuggestion)),
    }),
    Rpc.make("CommandCompletions", {
      payload: { line: Schema.String },
      success: reply(Schema.Array(CompletionCandidate)),
    }),
    /** The bookmarks panel's rows for a filter; a blank filter lists them all. */
    Rpc.make("BookmarkRows", {
      payload: { query: Schema.String },
      success: reply(Schema.Array(Bookmark)),
    }),
  );
}

export class ChromeRpcs extends chromeRpcs(import.meta.env.PROD) {}
