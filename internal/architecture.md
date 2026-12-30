# Architecture

This is the rulebook. If code does not fit one of these shapes, either the
shape is wrong or this page needs a deliberate change. Do not add a third way.

Kvist runs on [Effect](https://effect.website) 4 and an Elm-style architecture
(TEA). Svelte is the view layer in the renderers.

## The loop

```mermaid
flowchart LR
  subgraph pure["pure (no Effect runtime, no Electron, no DOM)"]
    U["update(msg, model, root)"]
    V["view(model)"]
  end
  E["Electron events / DOM events / RPC"] -- Msg --> S[Store]
  S -- msg + model --> U
  U -- "model', cmds, msgs" --> S
  S -- model --> V
  V -- "native layout / wire events / Svelte" --> R[Reconciler / RPC / Svelte]
  S -- Cmd --> I["interpret(cmd): Effect"]
  I -- "result Msg" --> S
```

Main owns the browser and native views. One chrome loop per window owns its UI,
including completion, palette and setup. These loops use the Effect Store.

Each tab has a smaller loop in its isolated preload. It receives commands and
reports focus and edits through typed handlers. It has no Effect Store and
loads hint and menu code only when needed.

The settings page and the other static local pages are not loops. They are
plain documents that talk to main over the `kvist://` scheme.

## Five building blocks

1. **Model.** Immutable, serialisable data. It never holds an Electron object,
   a DOM node, a callback, a fiber, or a promise. Those live in services, keyed
   by an id the model holds (`TabId`, `PromptId`, `DownloadId`).
2. **Msg.** A fact that happened, named in the past tense with its source:
   `TabTitleChanged`, `KeyPressed`, `ConfigLoaded`, `ChromeRequestedTab`. Each
   feature declares its Msgs with `Schema.TaggedUnion`. One declaration gives
   constructors, `match`, guards, and a wire codec. Every Msg has exactly one
   owning feature.
3. **update.** `(msg, model, root) → Next`. Pure and synchronous. `root` is the
   read-only whole tree, for reading other features' state. `Next` holds the
   new slice, `cmds` (work to do), and `msgs` (follow-ups for other features).
   Cross-feature reactions are always explicit follow-up Msgs. A feature never
   writes another feature's slice.
4. **Cmd.** An instruction, named in the imperative: `LoadUrl`, `FocusPage`,
   `RecordVisit`. Cmds are data (a `Schema.TaggedUnion` per feature), so update
   tests compare them with plain equality. A program may give a Cmd a key
   (`keyOf`). A new Cmd with the same key interrupts the running one. That
   replaces hand-written "latest request" counters.
5. **view.** A pure projection of the model.
   - Main has two views. **Native layout** says which tab views are visible and
     at what bounds; a reconciler applies the difference after every change.
     **Wire events** carry the initial strip, subsequent tab patches and
     other state changes to chrome.
   - In a renderer, the view is Svelte.

> **Rule:** State the native layer should _be in_ is derived and reconciled. Things it
> should _do_ are Cmds. Visibility, bounds, and z-order are derived. Navigate,
> focus, scroll, find, and click are Cmds.

## Why `update` is not an `Effect`

`update` could be an Effect that reads and writes a `SubscriptionRef` and calls
services directly. We reject that for the state-transition step only. `update`
still uses Effect's pure modules: `Schema` constructors, `Match`, `Option`,
`Array`, `HashMap`, `Data`, `Equal`. It does not use the `Effect` type, which
means no fibers, services, clock, or async.

| Concern                        | Pure `update`                              | `update` as an `Effect`                                                  |
| ------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------ |
| Keys answered on the same tick | Guaranteed by the type                     | Needs `runSync`, which throws at runtime once anything inside goes async |
| One transition at a time       | Each Msg is handled whole                  | Any async step lets two Msgs interleave                                  |
| Tests                          | `expect(update(msg, model)).toEqual(next)` | Every test provides layers and runs the effect                           |
| What a change can do           | Return data                                | `R` grows one service at a time                                          |
| Replay                         | A Msg log replays to the same model        | Clock, randomness, and database reads differ                             |

So **deciding** what happens next is `update`: pure, synchronous, total.
**Doing** it is `interpret`: an Effect, with services, errors, retries, scopes,
and cancellation.

Consequences:

- Anything `update` would look up must already be in the model. Bookmarked URLs
  are loaded into the model and kept current by Msgs.
- Time arrives in the Msg (`KeyPressed { at }`), or a Cmd asks for it and
  returns it as a Msg.
- Ids are counters in the model (`nextPromptId`), not `Random`.

If a feature needs several async steps with state checks in between, give it a
long-running interpreter. `update` stays pure.

## Store and runtime

`src/shared/tea/` holds the kernel. It knows nothing about Electron or the DOM.

- `dispatch(msg)` is **synchronous**. `before-input-event` must answer
  "consumed?" on the same tick, so the path from a key to the new model is plain
  code.
- Keys use a pure `resolveKey(model, input, source)`, which answers whether the
  key is consumed. The interceptor dispatches `KeyPressed` and calls
  `preventDefault` after the dispatch returns. `update` stays the only state
  writer.
- After dispatch drains follow-up Msgs, a changed model runs one synchronous
  projection pass per window. Compare inputs by reference before building
  views. A window subscription starts with the current model and stops when
  its scope closes. Chrome still consumes the store's `changes` stream.
- Dispatch is re-entrant. A Msg raised by a projection waits until the whole
  pass finishes. The store drains that queue before starting the Cmds.
- `make` takes an optional `Observer`, which sees every Msg, the Cmds it
  started and how each Cmd ended. Only agent mode passes one
  (`inspectable` in `src/shared/tea/inspect.ts`), for `pnpm drive`.
- Cmds start on the same tick, on fibers in the store's scope. Each one is
  wrapped so a failure is logged and never takes the loop down. Expected
  failures are typed errors that the interpreter turns into Msgs.

## Services and layers

- An external capability is a `Context.Service` class with a `static layer`:
  windows, tab views, the clipboard, the shell, session handlers, the ad
  blocker, SQL, repositories, config files, and style files.
- Only interpreters (`*.effects.ts`) and other services yield services. Programs
  never do.
- `src/main/index.ts` is the composition root. It builds the runtime, starts the
  session gates, starts the config and style watchers, probes first run, and
  wires Electron's lifecycle callbacks. It holds no feature logic.
- Import a layer, never a `makeX` constructor
  (`anti-slop-effect/no-service-constructor-imports`).

## Lifetimes

- Anything with a lifetime past its call is acquired with
  `Effect.acquireRelease` in a `Scope`. There are no hand-written `release`
  functions.
- Scopes nest: **app**, then **window**, then **tab** and **overlay**. Closing a
  tab's scope removes its listeners, its event stream, its RPC server, and its
  pending-prompt waiters. A resource that retires normally and one whose watched
  object disappears first take the same path.
- Electron events become streams (`Stream.callback`) forked in the scope of the
  resource they watch.
- **Nothing may cancel a quit.** Electron drops an `app.quit()` that lands on the
  same tick as the `will-quit` that cancelled it. The app scope closes on `quit`
  with a synchronous run, so every finalizer that must run at quit is
  synchronous. The SQL client closes there.

## IPC

- **Chrome uses Effect RPC.** The chrome preload forwards a `ChromeRpcs`
  port to chrome. A website cannot reach the port.
- Each `Subscribe` captures the current strip and registers for live events
  in one synchronous turn. `StateChanged` comes first. `EventLink` replays the
  latest values of other state tags, never past patches or one-off requests.
- Each changed strip produces one `TabsPatched` event. Remove by id, insert
  at final indices, merge changed fields, then update the active id. Chrome
  applies the batch in one update and keeps unchanged tab objects. A missing
  field means no change. A null favicon clears the icon. A false `dormant`
  removes that optional flag when a tab wakes.
- Chrome sends `dispatch(intent)` or asks a question through a request/response
  RPC. Every build checks these inputs. Only trusted success payloads from
  main skip Schema validation in production: the port carries structured
  clones. Development and tests check both directions. The three child
  documents have no preload, port or RPC group.
- Decode input at the trusted boundary with Schema: renderer reports, agent
  commands, `config.toml`, style files, SQL rows, and JSON columns.

## Tab preload

- **One connection per document.** The preload asks to connect with raw IPC.
  Main checks that the sender is the tab's current main frame and returns a
  command port and document ID. The preload keeps the port in its isolated
  world and queues initial reports until connected. It exposes nothing to the
  website.
- **Main validates the reports.** Reports sent by raw IPC name the document.
  Main checks the frame and document, decodes the payload, and matches replies
  to the current check, scroll batch, hint session or menu. An unanswered edit
  check never lets a tab go dormant.
- **Only focus, scrolling and edits start eagerly.** Main injects the built
  hint or menu script on first use in the same isolated world. The installer
  checks the document ID. Commands carry data over the port, not executable
  source. Only visible hints need to listen for scrolling. The preload can
  dismiss a menu request even while the menu script is loading. Menu commands
  and unload checks do not wait for scroll acknowledgments.
- **Work stops with the document.** Replacement or teardown closes the port
  and cancels pending commands and checks. Same-document navigation keeps the
  connection. The page observer runs only in agent or performance mode.

## UI documents and recovery

Tab views paint above the window's HTML. Each overlay needs its own native
view to cover a tab, but it doesn't need its own renderer process. The four
UI documents share one trust boundary: only load Kvist's own UI there.

1. `ChildViews` in main issues a one-use request for an exact URL and frame
   name. Only the current chrome may open it. Electron 45 passes the new
   webContents to `createWindow` at runtime. Adopt it rather than navigating
   a second time. Reject child popups, redirects and further navigation.
2. Main checks the loaded URL and process ID. Chrome's `ChildDocuments`
   imports the view, injects the current theme and mounts it in the child's
   document. Each child loads its own layered stylesheet. Read DOM APIs from
   the node's owner document, not the opener's globals.
3. On readiness, `OverlaySlot` applies the latest bounds and visibility
   before sending placement or opening state and focusing the view. Hidden
   children stay mounted at zero size. Retiring a request closes its scope;
   a late reply cannot affect its replacement.

The UI also shares a crash boundary. Only chrome's `render-process-gone`
handler starts recovery. Main retires children, drops completion geometry
and resets orphaned input modes. It reloads chrome without running window
startup or restoring the session again. Tabs stay alive.

`serve` replaces the port. The new subscription starts from the live tabs,
including any changes made while chrome was disconnected. Once
chrome has applied its theme, main reconciles open views. A palette starts
from its original text. If the palette cannot reopen, main dismisses it
and ends its input mode. Setup resumes with the last accepted choices,
manual overrides and save status. If chrome cannot reconnect or the
wizard cannot mount, main reverts the preview. A write already in progress
runs to completion. Main won't retry during reconnection, for 30 seconds
afterwards, or during shutdown.

## Renderer (Svelte)

- Chrome combines the feature programs in one root program. Each event from
  main is a Msg routed to the feature that owns it.
- One adapter holds the model in `$state.raw` and exposes `model` and `dispatch`.
  Updates keep structural sharing, so derived slices that did not change do not
  propagate.
- Components read `model`, call pure formatters, and `dispatch` Msgs. They never
  mutate and never call RPC.
- DOM effects (focus, select) are Cmds, interpreted by a `Dom` service.
  Measurement attachments dispatch Msgs.
- The styling rules in `AGENTS.md` are unchanged.

## Settings page

The settings page is a deliberate exception to the loop shape. It is a static
document under `public/settings/`, served by the `kvist://` scheme. It sends
JSON to main's protocol handler and gets snapshots back.

That shape fits the job: one page, a handful of forms, and a save that must
write whole files. Main still owns validation, previewing, and writing. The page
is never trusted. Only the admitted Settings tab’s main frame can call the
endpoints. A rejected view cannot call them while waiting for recovery.
Main stamps requests with the current Settings document generation. Leaving
the document invalidates pending previews, even if they have a newer revision.

## File layout

```
src/shared/tea/              Program, Next, Store (kernel; no Electron or DOM)
src/shared/schema/           wire schemas: ids, snapshots, intents, config
src/shared/rpc/              RpcGroups and the MessagePort protocol (both ends)
src/main/index.ts            composition root
src/main/app/                root program, runtime, store, window glue
src/main/features/<f>/
  <f>.program.ts             Model, Msg, Cmd, init, update   (pure)
  <f>.effects.ts             interpret(cmd), event streams   (Effect)
  <f>.program.test.ts        pure tests
src/main/services/<s>.ts     Context.Service + Layer around one capability
src/main/*.ts                Electron-facing modules: tab views, view stack,
                             overlays, local pages, settings page, config parsing
src/renderer/app/            root program, interpreter, store adapter
src/renderer/features/<f>/   same convention, plus Component.svelte and .css
src/renderer/lib/            shared chrome components and stores
src/overlay/, src/palette/, src/setup/   lazy views and chrome feature programs
src/preload/                 index.ts for chrome; page.ts and lazy scripts for tabs
public/                      static local pages: newtab, error, settings
```

Some features have no `*.effects.ts`, because their work is already in main's
other modules. The split matters where it applies; it is not a quota.

## Enforced, not advised

Lint rules in `vite.config.ts` enforce these:

| Glob                                                      | Rule                                                                                         |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `src/**/*.program.ts`                                     | No Effect runtime, `electron`, `svelte`, `node:*`, or services                               |
| `src/**/*.ts` except the kernel and tests                 | No `setTimeout`, `setInterval`, or `console`; no `node:fs`; no `@effect/platform-node` index |
| `src/main/services/downloads-gate.ts`                     | May use synchronous file system calls, because `will-download` must answer at once           |
| Renderer, overlay, palette, setup, shared `.svelte` files | No RPC imports; components dispatch                                                          |
| `src/**`                                                  | All `anti-slop-effect/*` rules                                                               |

A few files override the `unknown` rules because they are the boundary that
decodes unknown input: the RPC transport, the config parser, and the database
validation utility.

## Testing

- `*.program.test.ts` carries most of the coverage: given a model and a Msg,
  assert the model, `cmds`, and `msgs`. No runtime, no fakes.
- `*.effects.test.ts` tests interpreters against test layers: in-memory SQLite,
  recorder fakes for Electron services, and `TestClock` for debounce and
  throttle. Use `@effect/vitest` `it.effect` and `layer(...)`.
- End to end: CDP plus the main-process inspector, as
  [Scripts](scripts.md#local-ui-testing) describes.
- No module mocking. Layers make it unnecessary.

## Effect code style

- `Effect.gen(function* () { … })` for anything sequential. `pipe` for short
  combinator chains.
- Errors are `Schema.TaggedError` classes, handled with `catchTag`. Defects are
  bugs and are only logged.
- Branch on tagged values with `Match` or the union's own `match`. Build them
  with their constructors. Lint enforces both.
- `runFork`, `runSync`, and `runPromise` appear only in the composition root,
  the store kernel, and Electron callbacks that must answer synchronously.
- Comments follow the 40-word budget and plain-language rules in `AGENTS.md`.
