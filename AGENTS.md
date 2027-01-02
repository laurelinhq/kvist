# Kvist — agent notes

A TUI-styled, Chromium-backed browser: Electron + Svelte 5 + TypeScript, carrying
the [textfox](https://github.com/adriankarlen/textfox) aesthetic and a vim-modal
interaction model.

## Environment

Node version is pinned in `.node-version`; `pnpm` is the package manager.

## Docs

User docs live in `docs/`, split the way the Divio system splits them:
`tutorials/`, `how-to/`, `reference/`, and `explanation/`. Every page carries
`title`, `description` and `order` frontmatter, and the kvist website renders
them. They are for users, not contributors: no release steps, tooling, tests,
or source layout. Contributor docs live in `internal/`.

When you change behaviour, config, keys or theming, update the matching
page in the same change. Put a task in `how-to/`, an exact value in
`reference/`, and a reason in `explanation/`; keep `README.md` short and
link to the docs.

## Commands

The toolchain is [Vite+](https://npmjs.com/package/vite-plus); `vp` is the entry
point for everything. The `pnpm` scripts in `package.json` map directly to `vp`
subcommands. Two footguns:

- Import test helpers from `vite-plus/test`, not `vitest` — Vite+ bundles
  vitest rather than exposing it as a resolvable dependency.
- `defineConfig` must be imported from `vite-plus`, not `vite`, because the
  `fmt` and `lint` config lives there.

Workflow actions are pinned in `.github/workflows/actions.lock`, not by SHA in
the workflow. After adding or changing a `uses:` line, run `gh actions-lock`
(the `github/gh-actions-lock` extension). The Verify lockfile workflow fails
when the two drift.

## Architecture

**Read [`internal/architecture.md`](internal/architecture.md) first.** It is the
rulebook: Effect services and layers, an Elm-style loop (Model, Msg, pure
`update`, Cmds, view) in every process, scopes for lifetimes, and Schema for
untrusted input.

Where things are, with the _why_ living next to the code it constrains.

- **Three loop types.** Main (`src/main/app/`) and chrome (`src/renderer/app/`)
  use the `Store` in `src/shared/tea/`. The page preload uses small typed
  handlers without Effect. Completion, palette and setup are slices of chrome's
  program. They share its Svelte runtime, RPC connection and crash boundary.
- **Two preloads.** `src/preload/index.ts` forwards the chrome port through
  `window.kvist.connect()`. `src/preload/page.ts` keeps its port in the
  isolated world. Each has one entry in `vite.config.ts`.
- **Child documents are lazy.** Main's `ChildViews` admits one exact
  `window.open` request at a time per surface and adopts the supplied
  webContents. Chrome's `ChildDocuments` mounts Svelte into that document.
  Use the child's window for events and measurements. Hide unused views at
  zero size. Only chrome initiates [recovery](internal/architecture.md#ui-documents-and-recovery).
- **Tabs are `WebContentsView`s** made and destroyed by `TabViews` when the
  tabs feature says so, and hidden with `setVisible(false)` rather than
  detached. The visible tab and its bounds are derived (`layout`) and
  reconciled; nothing calls `setVisible` by hand.
- **`ViewStack` owns z-order.** Tab views and chrome overlays are siblings
  composited in the order they were added, so a tab opened while a dropdown
  is up would paint straight over it. Electron re-orders a child to the top
  when it is added again, which is what every `addPage` ends with.
- **Renderer owns layout.** The chrome measures its content area with a
  `ResizeObserver` and sends `ContentRectMeasured`; main derives the bounds.
  Tab orientation is a pure CSS concern.
- **Each element owns its visibility.** Config says where an element goes;
  the element decides whether it has anything to show, and renders nothing
  when it does not. CSS hides an empty slot and an empty region
  (`:not(:has(> *))`), so no list of open conditions lives anywhere else.
  The chrome's own visibility state (tab-strip auto-hide, a summoned hidden
  omnibox) is `features/layout/layout.program.ts`.
- **Chrome IPC is Effect RPC over a `MessagePort`.** Each subscription gets
  one current tab snapshot, then ordered patches. Chrome sends `dispatch(intent)`
  back. Main validates requests in all builds. Development and tests also
  validate replies from main. Tabs use a private command port and raw
  IPC reports checked by main. See [IPC](internal/architecture.md#ipc) and
  [Tab preload](internal/architecture.md#tab-preload).
- **The mode machine lives in main** (`features/vim`). `before-input-event`
  is synchronous and per-webContents, so keys are intercepted on both the
  page and the chrome, and `resolveKey` answers "consumed?" on the same tick.
  Any chrome control that accepts typing must ask for `insert` on focus, or
  normal mode eats every character.
- **Downloads, permissions and external protocols are session-scoped.** The
  gates in `src/main/services/` own the session handlers for the app's whole
  life and turn Chromium's callbacks into Msgs; the continuations wait in
  `Requesters`, released when answered or when their tab dies. A pending
  question captures normal mode as `prompt` mode (`y`/`n`).
- **`LegacyWindow` is transitional.** It lets main's Cmds reach the window
  glue in `src/main/app/window.ts` (commands, tab views).
  Shrink it; do not grow it.

## Resource lifetimes

See [Lifetimes](internal/architecture.md#lifetimes). Everything with a lifetime
past its call is acquired in a `Scope`, and scopes nest app → window → tab.

Nothing may cancel a quit. `will-quit` is cancellable, and Electron drops an
`app.quit()` that lands on the same tick as the `will-quit` that cancelled it
— so the "preventDefault, finish the work, re-arm the quit" shape leaves the
app alive in the dock with its teardown already run. The app scope closes on
`quit`, synchronously, and every quit-time finalizer is synchronous.

Ask two questions of every acquisition: how is it released when the resource
retires normally, and how is it released if the thing being watched
disappears first? `permissions.ts` once answered only the second, and every
resolved permission left a dead listener on a long-lived tab. A scope makes
both answers the same path.

## Persistence

SQLite through `effect/sql` and `@effect/sql-sqlite-node` (Node's built-in
`node:sqlite` driver; no native rebuilds). Rows and JSON columns are decoded
with `effect/Schema`.

- One `SqliteClient` for the app, closed with the app scope on `quit`, not
  `will-quit`: an app that keeps running with a closed connection throws
  out of every later query.
- Migrations are TypeScript modules in `src/main/db/migrations/`, run by
  the Effect `Migrator` at startup. To add a table, add the next numbered
  migration; never edit one that has shipped.
- Each table has a repository service (`HistoryRepo`, `BookmarksRepo`,
  `SessionRepo`, `ZoomRepo`) built from `SqlSchema` + a Schema row.
- `src/main/db/validation.ts` adapts a Schema failure to the `Problem`
  shape from `shared/config.ts`, so config-style `reportProblems` flows read
  validation errors from any boundary.

### The saved session

`features/session` decides when to save, when to ask and what to restore.

- **`clean_exit` records how the last run ended.** Saves while running set it
  to false, and the save on `close` sets it to true. Kvist asks only when it
  is false.
- **Nothing writes to the row while the question waits.** It is the only copy
  of the crashed session. Tabs opened meanwhile are saved after the answer.
- **The save while running is a projection, not a Cmd.** `delaySaves` waits
  3 s from the first change. A Cmd would hold up every `settle`, and a
  debounce would never fire on a page that keeps changing its URL.
- **It leaves out history.** Reading it from every page is slow. The save on
  `close` has it.
- **Windows needs `session-end`.** Electron sends no quit events there when
  the user logs out.

## Completion overlay

The omnibox dropdown is painted in a `WebContentsView` of its own
(`src/main/app/child-views.ts`, rendered by `src/overlay/`). Rendering it
in the page — the context menu's answer to the same problem — does not work
here: the page rect starts _below_ the omnibox, so a list anchored to that
input could never touch it.

The chrome keeps the state. `createCompletion` and `handleCompletionKey` stay
in the renderer; the overlay renders rows and reports which one was clicked.
That split is what lets the command line reuse it (KVI-41) without either
caller's rules leaking into the other.

Sizing runs the opposite way to the content rect: the chrome reports the
anchor, the overlay reports how tall it rendered, and main puts the two
together in `completion-bounds.ts`. Main never learns row heights, so a
retheme that changes them needs no main-side change.

A list is pinned to the view edge nearest its input: the top when it grows
down, the bottom when it grows up. So an unmeasured or stale height only adds
transparent space on the far side, and never pulls the list off its input.
An upward list is also drawn mirrored (`is-up`), with the first match nearest
the input, and `handleCompletionKey` flips the arrows to match.

The overlay also reports how far the list's `box-shadow` reaches
(`shadowReach`), and the view grows by it on every side but the input's. A
view over the input would take the input's clicks. A new shadow resizes
nothing, so the overlay counts rethemes and measures again after each one.

Both measurements travel unrounded, and that is load-bearing. A view's
bounds are whole device-independent pixels, but the omnibox is not — the
chrome measures its padding in `ch`, so the panel lands on fractions like
x=234.396. Rounding the view to the nearest whole pixel leaves its border up
to one device pixel from the panel's, and the two vertical lines visibly
fail to meet on one side only (whichever edge lost the coin flip). So the
view is the smallest whole-pixel rectangle _containing_ the true span, and
the list is placed at its exact fractional offset inside it, where CSS can
still address sub-pixels. `CompletionInset` carries that offset. The slack
is invisible because the overlay's document is transparent.

The slot is positioned absolutely rather than with margins: a margin would
collapse through the mount element, making an exact placement depend on
nothing above it ever gaining a border.

Two things that look like bugs and are not:

- **A hidden view never reports.** `setVisible(false)` stalls the rendering
  lifecycle, so no layout happens and no `ResizeObserver` fires — and a
  zero-width viewport measures wrong even when layout is forced. Revealing
  only after measuring therefore deadlocks. An unmeasured list is shown at
  every pixel it could use and shrinks once the real height arrives; the
  document is transparent, so the oversized rectangle shows nothing.
- **Render rows only after placement.** Main returns the fractional inset
  after sizing the view. Candidates and selection stay in chrome.

`completionOverlay.claim` in `src/renderer/lib/stores.svelte.ts` routes a
pick to the last input that showed the list. Only that input can hide it.
Accept the candidate itself on pointer down: blur can clear the list before
click. Keep the owner through hide and ask main to refocus chrome after a
pick or a press in the shadow margin.

## Command palette

`[layout.omnibox] region = "floating"` turns the omnibox into a palette
(KVI-59). It cannot be chrome HTML for the same reason as the completion
list: the chrome is the window's own webContents, and every tab view paints
above it. Chrome mounts `src/palette/App.svelte` into a child view.

- **Main owns open and closed** (`features/palette`). `o` and `:` summon it
  through `focus.omnibox` and `cmdline.open`, which check the layout at call
  time. The view's visibility and bounds are derived from the slice and the
  content rect, and reconciled.
- **The view covers the whole page rect** and its document is transparent.
  A click beside the panel lands on the palette's backdrop, which dismisses.
  A click on the page or the chrome blurs the palette's webContents, which
  dismisses too. Only a blur while the window still has focus hands the
  keyboard back to the page.
- **Shown before it is told to open.** A hidden view does not render, so
  main sizes and shows it first, then sends `Opened`, then focuses it.
- **Its keys go through the mode machine as `chrome` keys**, so insert and
  command mode let it type, and its own Escape is its own.
- **It replaces the status-row command line.** `statusLine()` never returns
  `"command"` while the omnibox floats, or that line would mount and steal
  focus. An idle row shows the mode and URL instead. With
  `address-in-tabs` and a tab strip that is always shown, the idle row shows
  nothing: the strip holds the URL and the mode.
- The draft stays in the palette's document, as the omnibox's does. Picked
  rows reuse `CompletionMenu` inline: the palette is already above the page,
  so it needs no second overlay.

## Setup wizard

Chrome mounts `src/setup/App.svelte` in a third child view. Main owns the
preview, the last accepted choices and any write in progress.

- **First run means no `config.toml` and no database.** `probeFirstRun`
  runs before the runtime is built, because building it creates the
  database. There is no marker: writing `config.toml` ends it.
- **The real chrome is the preview.** Each choice is rendered to TOML and
  CSS in main, loaded in memory by `ConfigFiles.preview` through the same
  pipeline as a save, and applied as `config.preview`. It outranks the
  files until it ends. A save during a preview is kept, not applied.
- **A saved preview ends on the next load**, not when the write lands.
  Ending it at once would flash the old look for the watcher's debounce.
- **Previews carry a revision.** The main program has no `keyOf`, so a
  slow preview can land after a newer one. The setup slice drops it.
- **First-run files are created, never replaced** (`flag: "wx"`). A
  `config.toml` that appears meanwhile wins, and the wizard closes.
  `config.css` is written only for a density other than normal. Later
  setup and `kvist://settings` saves patch `config.toml` and replace only the
  `/* kvist:settings:start */` block in `config.css`.
- **Focus asks for insert mode**, so every key reaches the wizard in
  either input mode. A blur does not close it: clicking the chrome to look
  at the preview is allowed.
- The wizard keeps its step and drafts in the chrome loop. Main checks what it is
  sent (`choicesProblem`) and does not trust the view.
- **`:setup` reopens the same wizard with active choices.**
  `kvist://settings` is the wider internal-tab editor for layout, theme tokens,
  and the live key binding inspector. Both use the same preview and config-file
  pipeline.

## Icons

Every icon is a token, so a recipe can draw text or pictures.
`<Icon role="close" glyph="x" />` (`src/shared/icons/Icon.svelte`) renders
the glyph as text. Under `--kv-icon-style: image` it hides the text and paints
the `--kv-icon-<role>` picture as a mask in `currentColor`.

- **The switch is a style query**, `@container style(--kv-icon-style: image)`.
  It reads the parent, so a subtree can switch on its own.
- **The pictures are generated.** `src/shared/icons/roles.ts` maps a role to
  a Lucide name, and `pnpm icons` writes `src/shared/styles/icons.css` from
  `lucide-static`. A test fails when the two drift. `lucide-static` is pinned
  to an exact version, so an upgrade is a reviewed change to `icons.css`.
- **The data URIs are URL-encoded, not base64**, and escape `;` and braces.
  The token tests split declarations on them.
- **A new control with an icon needs both a role and a glyph.** TUI shows the
  glyph, and every built-in recipe must look right under both styles.
- Local pages get no component CSS, so `public/newtab/style.css` carries its
  own `.kv-icon` rule.

## New tab art

The clock on `kvist://newtab` is one moving shape in three styles
(`public/newtab/art/`). `--kv-newtab-art` picks the style.

- **Shapes are data, not SVGs or fonts.** `figures.js` holds the logo path and
  the digits as pen strokes. A system font would differ on each platform.
- **Distances must stay exact** (`fields.js`). `print` draws its outline and
  shadow away from the edge, where a rasterised distance visibly wobbles.
- **A still page draws nothing.** Frames run only while something moves. The
  GPU context is dropped soon after, and the canvas keeps the last bitmap.
- **The page must work without the art.** Any failure adds `is-plain`, which
  shows the text clock.
- **`public/` is outside the bundle budgets, `tokens.css` is not.** Main and
  chrome both ship it, so a new token costs bytes twice.

## Window buttons

macOS keeps its frame (`titleBarStyle: "hidden"`) so the native traffic
lights exist; they start hidden. Elsewhere the window is frameless and the
chrome draws buttons. `WindowControls.svelte` sits in the tab strip and
reports its slot as `WindowControlsMeasured`; a slot that CSS hides measures
empty and reports null. Main derives `trafficLights` in
`features/window` and reconciles them. A press is a direct window call in the
chrome's `Dispatch`, like `ChromeBackgroundMeasured`, so `LegacyWindow` does
not grow.

The slot that mounted last owns the report. Moving the tab strip mounts the
new slot before the old one is destroyed, and the old one's null must not win.

## In-page vim

Main owns hint mode and loads the hint script on first use in each document.
The script matches keys and draws labels in the isolated world. Labels are
inline-styled because a page stylesheet could hide a class with `!important`.

## Context menu

Main loads the menu script in the page's isolated world on first use. A
native `Menu` cannot be themed, so the script renders it in a closed shadow
root.

## Ad blocking

`@ghostery/adblocker-electron` against `session.defaultSession`, not uBlock —
Electron 45's `chrome.webRequest` is incomplete, so the classic build dies
and uBlock Origin Lite's rulesets register but are never enforced.

Generic cosmetic filters are keyed on real domains, so a page served from a
bare IP gets none of them. Test cosmetic filtering against an actual site;
localhost will read as a false negative.

## Svelte tooling

The Svelte MCP server exposes official Svelte 5 / SvelteKit docs and a
code-aware autofixer; the `svelte-code-writer` and `svelte-core-bestpractices`
skills cover the same ground. Use them whenever a `.svelte` file or
`.svelte.ts`/`.svelte.js` module is being created, edited, or analyzed.

- `list-sections` first to find what applies, then `get-documentation` for
  those sections — don't fetch a kitchen-sink dump.
- `svelte-autofixer` after writing Svelte code. Keep iterating until it
  returns nothing.
- `playground-link` only after the user asks for one, and never for code
  already on disk.

This file's styling rules override anything the docs or autofixer suggest.
The `@layer` system, no-`<style>`-block, and no-`!important` rules are
load-bearing — see "Styling rules" below.

## Styling rules

These are load-bearing for the product, not preferences. Hackability is the
point: users retheme the chrome from `~/.config/kvist/config.css`.

- **Never use a Svelte `<style>` block.** Scoped styles compile to hashed
  selectors users cannot predict or outrank.
- **No Tailwind or utility classes.** Atomic classes leave nothing semantic to
  override.
- Plain `.css` files colocated with their component, imported from the
  component. Reset and tokens live in `src/shared/styles/` — the local pages
  and the context menu are themed from them too, so they are shared, not
  renderer-owned.
- Everything Kvist ships goes inside
  `@layer kvist.reset | tokens | recipe | colorscheme | components`.
  User CSS is injected unlayered, which beats every layer regardless of
  specificity — so never rely on specificity to win, and never use
  `!important`.
- Classnames are `kv-` prefixed block/element (`.kv-tab__title`) with `is-`
  state classes (`.is-active`).
- Tokens are three-tier: a `--kv-color-*` palette of roles (each a
  `light-dark()` pair), metrics (border, radius, shadow, density), and part
  tokens (`--kv-tab-active-bg`) built from both. Components read part tokens
  only. `src/shared/styles/tokens.test.ts` fails on a colour literal, a
  literal border or shadow, an undeclared token, or a layer order that
  differs. Add a part token when a value is something a user might plausibly
  want to change.
- **Recipes and colorschemes are separate.** A built-in recipe
  (`src/main/recipes/`) sets no `--kv-color-*` and no `color-scheme`. Palettes
  live in `src/main/colorschemes/`, and each sets every role, light and dark.
  `appearance` becomes `color-scheme` in the colorscheme layer
  (`themeCss`). `tokens.test.ts` enforces both rules.
- The CSS build target keeps `light-dark()` native (`cssTarget` in
  `vite.config.ts`). The polyfill for older targets ignores a `color-scheme`
  set in `config.css`.

`src/renderer/styles/index.css` must stay the first import in `main.ts`; layer
order depends on it being emitted first.

## Testing UI changes

Assert on the running app, not on internals. `pnpm drive` runs an isolated
Kvist in agent mode: its own temp profile, no dock icon, never frontmost,
and still rendering while covered, minimised or on another Space. The
user's own Kvist and profile are untouched, so test while they work.

```sh
pnpm drive start                     # builds if dist/ is missing; --build to rebuild
pnpm drive dispatch main '{"_tag":"TabOpenRequested","url":"http://127.0.0.1:8765/","background":false,"origin":null,"opener":null}'
pnpm drive keys tab "G"              # real key presses, through before-input-event
pnpm drive settle                    # wait for every loop to go idle; no sleeps
pnpm drive state main vim.mode       # loops: main, chrome, page
pnpm drive eval chrome "getComputedStyle(document.body).color"
pnpm drive shot --out /tmp/shot.png  # the whole window, overlays included
pnpm drive log chrome                # Msgs, the Cmds they started, how each ended
pnpm drive restart                   # quit and start again in the same profile; --kill to crash it
pnpm drive stop
```

`pnpm drive help` lists every command. The bridge is `src/main/agent/`, and
agent mode is off in a packaged build. It also needs a profile that
`pnpm drive` made, and the bridge refuses a socket in a folder others can
enter. `--config file` seeds `config.toml`.
To test the palette, seed it with:

```toml
[layout.omnibox]
region = "floating"
```

For `state`, `dispatch` and `log`, `overlay`, `palette` and `setup` name chrome
slices. For `eval`, `keys` and `shot` they name actual child documents.

`dispatch` decodes JSON with the loop's Msg schema. JSON has no `undefined`,
so a missing key counts as `undefined` where the field allows it. `eval tab`
runs in the page's own world; `eval page` runs in the tab preload's isolated
world. Keys use vim notation (`:open<CR>`, `<Esc>`, `<C-d>`), and capitals
get Shift. With no target, keys go to the palette or setup wizard when one
is open, else the focused view.

**Needs focus.** Native webContents focus cannot be emulated, so these
paths only run in a focused window. Run `pnpm drive raise` first, on purpose:

- The palette closes on the palette webContents' `blur` and checks
  `win.isFocused()` (`src/main/app/window.ts`).
- The setup wizard enters insert mode on the native `focus` event
  (`src/main/app/window.ts`).
- A focused page field enters insert mode only when the tab has native focus:
  `TabViews.setEditable` sends `tab.isFocused()`.

DOM focus events do fire in the background. Focusing an element that already
has focus fires nothing, so blur between assertions.

A locked or blanked screen still stops rendering. Check a rAF frame count
before concluding that a scroll-driven handler is broken.

Outbound network is often blocked; serve a local test site instead of relying on
public URLs. Beware `pkill -f` with a pattern matching the repo path — it
matches its own shell command line.

## Measuring performance

`pnpm perf run` measures memory and responsiveness against an isolated
Kvist, and `pnpm perf compare` diffs two results files. It runs `dist/`, so
build first. Measure before a performance change and after it, on the same
machine. Metrics, scenarios and baselines are in
[`internal/performance.md`](internal/performance.md).

Probes record only in perf mode (`KVIST_PERF=1` under agent mode). Each entry
point in `src/main/agent/perf.ts` returns at once otherwise, so call sites
need no guard. Perf mode keeps Chromium's throttling of hidden tabs, unlike
plain agent mode.

## Performance budgets

`tools/perf/budgets.json` holds every performance budget. A change that breaks
one fails CI, like a failing test. Details are in
[`internal/performance.md`](internal/performance.md#budgets).

- Run `pnpm build && pnpm perf check` before you call a change done. It takes
  about a minute and a half. Run `pnpm perf check --timing` too for a change
  that aims at performance, or that could leak.
- **Never raise a budget on your own.** That means a higher `max`, a wider
  tolerance, a new waiver or a higher waiver ceiling. Report the broken budget
  to the user and ask. If they approve, change the number and its `why` in
  the same diff.
- Remove a waiver in the change that fixes its number. A `STALE` waiver fails
  the check.
- A new repository query needs a call in
  `src/main/db/query-plans.test.ts`, and a plan that uses an index.

## Extensions

Extension support is planned, not implemented. Electron implements too little of
the `chrome.*` API for today's extensions to work broadly; KVI-19's uBlock
findings are the evidence. Treat it as a fresh initiative, shaped around what
Electron does implement. KVI-18 (unpacked-extension loading) and KVI-20
(Bitwarden) stay closed.

## Gotchas

- oxlint's `no-unassigned-vars` does not understand Svelte's `bind:this`; use
  `$state<T>()` rather than adding a lint override.
- **`Schema.optionalKey` rejects a key that is present but undefined.** A
  candidate built as `{ hint: undefined }` fails to encode, and the whole
  RPC reply or intent is dropped without a word. Leave the key out instead.
- **An `$effect` that dispatches must not read `app.model` directly.**
  `app.model` is one signal, and every dispatch replaces it, so the effect
  reruns forever. Read the value through a `$derived`, which only changes
  when the value does.
- **A stylesheet shared by two documents starts with the layer order.** The
  build puts it in a chunk that loads before each document's own CSS, and a
  bare `@layer kvist.components` there would make components the lowest
  layer. See `src/shared/completion/CompletionMenu.css`.
- **A test that says "Vitest failed to find the current suite"** after a
  dependency change is reading a stale transform. Delete
  `node_modules/.vitest-cache`.
- **Kernel dispatch is synchronous and re-entrant.** A Cmd starts on the
  same tick as the Msg that produced it, so an interpreter that dispatches
  synchronously queues its Msg behind the current one. Reading the model
  right after `dispatch` sees the new state.

## Comments

A comment is a liability: the code changes and the comment does not, so it
rots into something false next to something true. Before writing one, look
for a way to make the code state its own intent — a renamed variable, an
extracted function with a name that carries the reasoning, a type that makes
an invalid state unrepresentable. Reach for a comment only once that search
comes up empty.

When a comment is the right call, it earns its place by saying something the
code cannot: why this exists, why the obvious alternative was rejected, what
breaks if it is removed, what invariant a caller must not violate. It never
narrates what the code already says — that's the copy that goes stale first.
Write it to ISO 24495-1:2023 plain language: short sentences, common words,
active voice, one idea per sentence.

This is not a one-time filter. Re-examine every comment a change touches —
if the code around it moved, the comment's reason to exist may have moved
with it, or vanished.

The budget is enforced, not just advised: a prose comment carries at most 40
words, and consecutive `//` lines count as one. Directives, license notices,
and generated files are excluded — nothing else is, so JSDoc and SAFETY
justifications obey the same cap. When reasoning truly earns its length, it
moves to documentation beside the code it explains — not to discard it, but
so the length lives where it can still be checked against reality. Files
that already carried overruns are grandfathered in
`tools/oxlint/anti-slop/verbose-comment-baseline.ts`; that list only
shrinks — a file with no overruns left fails the lint until its entry is
pruned.

## Tracking

Work is tracked in Linear: team `KVI`, project "Kvist Browser", with the
plan's phases modelled as project milestones. Close issues as work lands, and
leave a comment when something non-obvious came up — those comments are the
main record of why things are the way they are.

Phases are not strictly sequential. Agreed order: 0 → 1 → 2 → 3 (chrome-level
vim only) → 4 (uBlock only) → 3 (in-page vim) → 3.5 → 5 → 6 → 7.

Extension support is planned as its own initiative. It is not a resumed KVI-18
or KVI-20: both are closed, and the evidence from them shapes the new design.
It is not part of the core phase count.

Out of scope unless revisited: history/bookmark sync and extension-store
integration. Extension support and a wider settings UI are planned; see the
user-facing scope in `docs/explanation/what-kvist-is.md`.
