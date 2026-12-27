import { Effect, Exit, Scope, Stream } from "effect";
import { ChromeIntent, ChromeRpcs } from "../../shared/rpc/chrome";
import { openClient, receivePort } from "../../shared/rpc/client";
import { ChildDocuments } from "./child-documents";
import type { ChildRequest } from "../../shared/schema/surface";
import type { CompletionCandidate } from "../../shared/schema/completion";
import { interpretAll, interpretersFor, type Store } from "../../shared/tea/store";
import * as Bookmarks from "../features/bookmarks/bookmarks.program";
import * as Downloads from "../features/downloads/downloads.program";
import * as Layout from "../features/layout/layout.program";
import * as Link from "../features/link/link.program";
import { type Cmd, type Model, Msg, program, surfaceTags } from "./program";
import { documentInspection, perfDocument } from "../../shared/agent-document";
import { watchFrames } from "../../shared/perf/frames";
import { inspectable } from "../../shared/tea/inspect";

const client = receivePort(() => window.kvist.connect()).then((port) =>
  openClient(ChromeRpcs, port),
);

/** Elements a Cmd may focus, registered by the component that renders each. */
const elements = new Map<string, HTMLElement>();

/** Whoever showed the completion list last; a picked row goes to it. */
let acceptCompletion: ((candidate: CompletionCandidate) => void) | null = null;

const documentScope = Effect.runSync(Scope.make());
const children = new ChildDocuments(documentScope);
let connected = false;

function prepared({ surface, id }: ChildRequest, ready: boolean): void {
  app.dispatch(
    Link.Msg.cases.IntentSent.make({
      intent: ChromeIntent.cases.ChildPrepared.make({ surface, id, ready }),
    }),
  );
}

const interpreter = interpretersFor<Msg, Cmd, never, never>();

const interpret = interpretAll<Msg, Cmd, never, never>([
  interpreter(Link.Cmd, (cmd) =>
    Link.Cmd.match(cmd, {
      SendToMain: ({ intent }) =>
        Effect.promise(() => client).pipe(
          Effect.flatMap((rpc) => rpc.Dispatch(intent)),
          Effect.ignore,
        ),
      InjectCss: ({ css }) =>
        Effect.sync(() => {
          children.applyCss(css);

          if (!connected) {
            connected = true;
            app.dispatch(
              Link.Msg.cases.IntentSent.make({
                intent: ChromeIntent.cases.ChromeConnected.make({}),
              }),
            );
          }
        }),
      OpenChild: ({ request }) =>
        Effect.sync(() => {
          if (!children.open(request)) prepared(request, false);
        }),
      MountChild: ({ request }) =>
        Effect.promise(async () => {
          const ready = await children.mount(request).catch(() => false);
          prepared(request, ready);
        }),
      ForgetChild: ({ request }) => Effect.sync(() => children.forget(request)),
      FocusElement: ({ name }) => Effect.sync(() => elements.get(name)?.focus()),
      AcceptCompletion: ({ candidate }) => Effect.sync(() => acceptCompletion?.(candidate)),
    }),
  ),
  interpreter(Bookmarks.Cmd, (cmd, dispatch) =>
    Bookmarks.Cmd.match(cmd, {
      FetchBookmarks: ({ query }) =>
        Effect.sleep(Bookmarks.DEBOUNCE).pipe(
          Effect.andThen(Effect.promise(() => client)),
          Effect.flatMap((rpc) => rpc.BookmarkRows({ query })),
          Effect.flatMap((rows) =>
            Effect.sync(() =>
              dispatch(Bookmarks.Msg.cases.BookmarksFetched.make({ query, rows: [...rows] })),
            ),
          ),
          Effect.ignore,
        ),
    }),
  ),
  interpreter(Downloads.Cmd, (cmd, dispatch) =>
    Downloads.Cmd.match(cmd, {
      LingerDownloads: () =>
        Effect.sleep(Downloads.LINGER).pipe(
          Effect.andThen(
            Effect.sync(() => dispatch(Downloads.Msg.cases.DownloadsLingerEnded.make({}))),
          ),
        ),
    }),
  ),
  interpreter(Layout.Cmd, (cmd, dispatch) =>
    Layout.Cmd.match(cmd, {
      PeekTabStrip: ({ millis }) =>
        Effect.sleep(millis).pipe(
          Effect.andThen(Effect.sync(() => dispatch(Layout.Msg.cases.TabStripPeekEnded.make({})))),
        ),
    }),
  ),
]);

// Raw: the model is replaced wholesale with structural sharing, never mutated,
// so a slice that did not change does not propagate.
let model = $state.raw<Model>(program.init.model);

const store: Store<Model, Msg> = Effect.runSync(
  inspectable("chrome", Msg, documentInspection(), program, interpret, surfaceTags).pipe(
    Scope.provide(documentScope),
  ),
);

const frames = perfDocument()
  ? Effect.runSync(watchFrames(program.init.model.main.mode).pipe(Scope.provide(documentScope)))
  : undefined;

window.addEventListener("unload", () => Effect.runSync(Scope.close(documentScope, Exit.void)), {
  once: true,
});

Effect.runSync(
  Stream.runForEach(store.changes, (next) =>
    Effect.sync(() => {
      model = next;
      frames?.changed(next.main.mode);
    }),
  ).pipe(Effect.forkScoped, Scope.provide(documentScope)),
);

void client.then((rpc) =>
  Effect.runFork(
    Stream.runForEach(rpc.Subscribe(), (event) => Effect.sync(() => app.dispatch(event))),
  ),
);

/** The chrome's loop, as components see it: read `model`, `dispatch` Msgs. */
export const app = {
  get model(): Model {
    return model;
  },
  dispatch: (msg: Msg): void => store.dispatch(msg),
};

/** Questions main answers, for completion sources; components never hold the client. */
export const queries = {
  omniboxSuggestions: (query: string) =>
    client.then((rpc) => Effect.runPromise(rpc.OmniboxSuggestions({ query, source: "omnibox" }))),
  paletteSuggestions: (query: string) =>
    client.then((rpc) => Effect.runPromise(rpc.OmniboxSuggestions({ query, source: "palette" }))),
  commandCompletions: (line: string) =>
    client.then((rpc) => Effect.runPromise(rpc.CommandCompletions({ line }))),
};

/** Lets a Cmd focus `name`; the returned function forgets it. */
export function registerElement(name: string, element: HTMLElement): () => void {
  elements.set(name, element);

  return () => {
    if (elements.get(name) === element) elements.delete(name);
  };
}

/** The input now showing the completion list receives the row picked in it. */
export function claimCompletion(accept: (candidate: CompletionCandidate) => void): void {
  acceptCompletion = accept;
}
