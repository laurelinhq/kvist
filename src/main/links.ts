import { Data, Deferred, Effect } from "effect";
import type { ChromeEvent } from "../shared/rpc/chrome";
import { PageEvent } from "../shared/rpc/page";
import type {
  BrowserState,
  FindResult,
  Message,
  Mode,
  ScrollCommand,
  TabPatch,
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
  patches(patches: ReadonlyArray<TabPatch>): void;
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

export const chromeEvent = Data.taggedEnum<ChromeEvent>();

export function chromeLink(snapshot: () => BrowserState): Link<ChromeEvent, ChromeSenders> {
  const event = chromeEvent;

  const events = new EventLink<ChromeEvent>(
    [
      "ConfigChanged",
      "ModeChanged",
      "FindResultChanged",
      "DownloadsChanged",
      "MessageChanged",
      "PromptChanged",
      "WindowStateChanged",
    ],
    () => event.StateChanged({ state: snapshot() }),
  );

  return {
    events,
    send: {
      patches: (patches) => events.publish(event.TabsPatched({ patches })),
      config: (config) => events.publish(event.ConfigChanged({ config })),
      mode: (mode) => events.publish(event.ModeChanged({ mode })),
      focusOmnibox: () => events.publish(event.OmniboxFocusRequested()),
      findResult: (result) => events.publish(event.FindResultChanged({ result })),
      downloads: (downloads) => events.publish(event.DownloadsChanged({ downloads })),
      downloadsToggle: () => events.publish(event.DownloadsToggled()),
      message: (message) => events.publish(event.MessageChanged({ message })),
      prompt: (prompt) => events.publish(event.PromptChanged({ prompt })),
      bookmarksOpen: () => events.publish(event.BookmarksOpenRequested()),
      bookmarksChanged: () => events.publish(event.BookmarksChanged()),
      windowState: (window) => events.publish(event.WindowStateChanged({ window })),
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
