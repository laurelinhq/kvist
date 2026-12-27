# Input modes

A browser shares the keyboard with web pages, text fields, and the chrome.
Something must decide who owns each key. Kvist does it with modes.

## The two engines

`vim` is modal. A key means one thing in normal mode and something else in
insert mode. You choose the mode, so a single letter can be a command.

`standard` is modal only in a weaker sense: plain keys go to the page, and
chords go to the browser. That is how every other browser works, and it is the
right default for people who do not want to learn a mode system.

Both engines share one command registry. A preset picks an engine and the keys
it starts from. That is why a recipe can say `mode = "standard"` without
carrying a second implementation.

## Where a key is decided

Electron's `before-input-event` is synchronous and belongs to one webContents.
Main must answer "did Kvist consume this key?" before the page sees it, so the
decision cannot wait on a promise or a round trip.

So main intercepts keys twice:

- on every tab's webContents, and
- on the chrome's webContents.

Both call the same pure function, `resolveKey`. It answers whether the key is
consumed, as a boolean. The interceptor then dispatches `KeyPressed`, and calls
`preventDefault` after the dispatch returns. The model is updated on the same
tick, and dispatch is the only writer.

This is also why `update` is pure. See
[Architecture](architecture.md#why-update-is-not-an-effect).

## Insert mode is a request

Normal mode consumes plain letters. A text field would never see them. So a
control that accepts typing asks for insert mode when it takes focus: the URL
bar, the command line, the find line, the palette, and the setup wizard.

Forget that request, and normal mode eats every character typed into the
control. It is the first trap in every new input.

Leaving works the same way. A blur or Escape drops to normal, except where the
window itself lost focus. Pulling the keyboard onto the page because you
switched apps would be a surprise.

## Prompt mode

A permission question must be answerable without a mouse. Main captures normal
mode as `prompt` for as long as a question waits, so `y` and `n` answer it and
nothing else reaches the page.

The prompt does not interrupt typing. A question that arrives while you are in
insert, command, or find mode waits, and takes over on the way back through
normal.

The answer is remembered for the origin until the browser restarts. Forgetting
the queue and letting a question expire would be worse: a page could ask again
on every click.

## The page's half

Main owns hint mode. The first hint command in a document loads the hint
script into the tab's isolated world. Main queues keys while it loads, so
typing a label right after `f` still works. The script draws labels, matches
keys locally, and reports what the user selected.

The hint script listens for scrolling only while labels are visible. A scroll
dismisses them because they no longer line up with their targets.

Hint labels are inline-styled rather than classed. The page's own stylesheet is
hostile territory, and a class is one `!important` away from being hidden.

## Standard mode

Standard mode keeps the same command registry and the same chord parser. It
just starts from a different default key set and reads only `chords`.

Plain keys fall through to the page. Shortcuts work wherever focus is, even
while you type in the URL bar. A permission question shows Allow and Deny
buttons and does not take the keyboard.

## Where the rules live

- `src/main/features/vim/` holds the mode machine, the key parser, and the
  matcher.
- `src/main/commands.ts` holds every command and its default keys.
- `src/preload/hints.ts` holds the in-page half.
- `docs/reference/keybindings.md` holds the published tables.
