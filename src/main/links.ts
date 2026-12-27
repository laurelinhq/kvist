import { Deferred, Effect } from "effect";
import { ChromeEvent } from "../shared/rpc/chrome";
import { PageEvent } from "../shared/rpc/page";
import type {
  BrowserState,
  FindResult,
  Message,
  Mode,
  ScrollCommand,
  WindowState,
} from "../shared/schema/browser";
import type { UserConfig } from "../shared/schema/config";
import type { ContextMenuState } from "../shared/schema/context-menu";
import type { DownloadState } from "../shared/schema/downloads";
import type { PromptWire } from "../shared/schema/prompts";
import { EventLink } from "./services/event-link";

/** A surface's events, and the calls main makes to publish them. */
export interface Link<E extends { readonly _tag: string }, S> {
  readonly events: EventLink<E>;
  readonly send: S;
}

/** What main says to the chrome, as calls; each one publishes an event. */
export interface ChromeSenders {
  state(state: BrowserState): void;
  config(config: UserConfig): void;
  mode(mode: Mode): void;
  focusOmnibox(): void;
  findResult(result: FindResult | null): void;
  downloads(downloads: ReadonlyArray<DownloadState>): void;
  downloadsToggle(): void;
  message(message: Message | null): void;
  prompt(prompt: PromptWire | null): void;
  bookmarksOpen(): void;
  bookmarksChanged(): void;
  windowState(window: WindowState): void;
}

export function chromeLink(): Link<ChromeEvent, ChromeSenders> {
  const events = new EventLink<ChromeEvent>([
    "StateChanged",
    "ConfigChanged",
    "ModeChanged",
    "FindResultChanged",
    "DownloadsChanged",
    "MessageChanged",
    "PromptChanged",
    "WindowStateChanged",
  ]);

  const event = ChromeEvent.cases;

  return {
    events,
    send: {
      state: (state) => events.publish(event.StateChanged.make({ state })),
      config: (config) => events.publish(event.ConfigChanged.make({ config })),
      mode: (mode) => events.publish(event.ModeChanged.make({ mode })),
      focusOmnibox: () => events.publish(event.OmniboxFocusRequested.make({})),
      findResult: (result) => events.publish(event.FindResultChanged.make({ result })),
      downloads: (downloads) => events.publish(event.DownloadsChanged.make({ downloads })),
      downloadsToggle: () => events.publish(event.DownloadsToggled.make({})),
      message: (message) => events.publish(event.MessageChanged.make({ message })),
      prompt: (prompt) => events.publish(event.PromptChanged.make({ prompt })),
      bookmarksOpen: () => events.publish(event.BookmarksOpenRequested.make({})),
      bookmarksChanged: () => events.publish(event.BookmarksChanged.make({})),
      windowState: (window) => events.publish(event.WindowStateChanged.make({ window })),
    },
  };
}

/** What main says to one tab. */
export interface PageSenders {
  checkEdits(): Effect.Effect<boolean>;
  pageBlur(): void;
  pageScroll(command: ScrollCommand): void;
  hintsShow(): void;
  hintsKey(key: string): void;
  hintsHide(): void;
  contextMenu(menu: ContextMenuState | null): void;
}

interface PageLink {
  send: PageSenders;
  checkedEdits(request: number, clean: boolean): void;
  disconnect(): void;
}

export function pageLink(publish: (event: PageEvent) => boolean): PageLink {
  const event = PageEvent.cases;
  const waiting = new Map<number, Deferred.Deferred<boolean>>();
  let nextRequest = 0;

  return {
    disconnect: () => {
      for (const reply of waiting.values()) Deferred.doneUnsafe(reply, Effect.succeed(false));
      waiting.clear();
    },
    checkedEdits: (request, clean) => {
      const reply = waiting.get(request);

      if (reply) Deferred.doneUnsafe(reply, Effect.succeed(clean));
    },
    send: {
      checkEdits: () =>
        Effect.acquireUseRelease(
          Effect.map(Deferred.make<boolean>(), (reply) => {
            const request = ++nextRequest;
            waiting.set(request, reply);

            return { request, reply };
          }),
          ({ request, reply }) =>
            Effect.suspend(() =>
              publish(event.TabUnloadCheckRequested.make({ request }))
                ? Deferred.await(reply)
                : Effect.succeed(false),
            ).pipe(
              Effect.timeoutOrElse({ duration: "1 second", orElse: () => Effect.succeed(false) }),
            ),
          ({ request }) =>
            Effect.sync(() => {
              waiting.delete(request);
            }),
        ),
      pageBlur: () => void publish(event.BlurRequested.make({})),
      pageScroll: (command) => void publish(event.ScrollRequested.make({ command })),
      hintsShow: () => void publish(event.HintsShown.make({})),
      hintsKey: (key) => void publish(event.HintKeyPressed.make({ key })),
      hintsHide: () => void publish(event.HintsHidden.make({})),
      contextMenu: (menu) => void publish(event.ContextMenuChanged.make({ menu })),
    },
  };
}
