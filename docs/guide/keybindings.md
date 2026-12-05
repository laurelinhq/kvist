---
title: "Keybindings"
description: "Vim and standard keys, commands, modes, and how to rebind them."
order: 3
---

Kvist has two key sets. Vim mode is the default and is described first.
Set `[input] mode = "standard"` for the shortcuts every other browser uses;
see [Standard mode](#standard-mode).

Kvist has six modes: **normal** (default, keys are commands), **insert**
(typing goes to a focused field or the omnibox), **command** (a `:` line at
the bottom that runs a command on submit), **hint** (labels are shown on the
page and typing one follows it), **find** (a `/` line that searches the
page as you type), and **prompt** (a permission question is waiting for an
answer).

Escape always returns to normal mode and blurs whatever had focus, except in
prompt mode, where it denies the permission question instead.

## Normal mode

| Key  | Action                              |
| ---- | ----------------------------------- |
| `t`  | New tab                             |
| `x`  | Close active tab                    |
| `X`  | Reopen the last closed tab          |
| `gt` | Next tab                            |
| `gT` | Previous tab                        |
| `H`  | Back                                |
| `L`  | Forward                             |
| `r`  | Reload                              |
| `j`  | Scroll down                         |
| `k`  | Scroll up                           |
| `d`  | Scroll half a screen down           |
| `u`  | Scroll half a screen up             |
| `gg` | Scroll to the top                   |
| `G`  | Scroll to the bottom                |
| `f`  | Hint mode: label every link         |
| `/`  | Find mode: search the page          |
| `n`  | Next match                          |
| `N`  | Previous match                      |
| `i`  | Insert mode (focus the page)        |
| `o`  | Insert mode, focused on the omnibox |
| `B`  | Bookmark the page, or remove it     |
| `gb` | Open the bookmarks panel            |
| `:`  | Command mode                        |

## Commands

| Command                             | Action                                            |
| ----------------------------------- | ------------------------------------------------- |
| `:o <url>`, `:open <url>`           | Navigate the active tab                           |
| `:tabnew <url>`                     | Open a new tab; homepage if no URL is given       |
| `:r`, `:reload`                     | Reload the active tab                             |
| `:q`, `:quit`                       | Close the active tab                              |
| `:undo`                             | Reopen the last closed tab                        |
| `:tab.select <n\|last>`             | Go to tab `n`, or the last tab                    |
| `:downloads`                        | Keep the downloads panel open, or let it go       |
| `:bookmark`                         | Bookmark the page, or remove its bookmarks        |
| `:bookmarks`                        | Open the bookmarks panel                          |
| `:downloads.clear`                  | Forget the downloads that have finished           |
| `:downloads.cancel [n]`             | Stop row `n`, or the newest live transfer         |
| `:recipe [name]`                    | Switch recipe; no name shows the current one      |
| `:colorscheme [name]`, `:colo`      | Switch colorscheme; no name shows the current one |
| `:appearance [dark\|light\|system]` | Set light or dark; no value shows the current one |
| `:qa`                               | Quit Kvist                                        |

## Hint mode

`f` labels every link, button and field currently on screen. Type a label to
follow it; Escape gives up. Hinting a text field focuses it and drops you
straight into insert mode. Labels are drawn from the home row and are all the
same length, so a hint fires as soon as its last key lands.

Only what is visible gets a label — scroll first, hint second.

## Find mode

`/` opens a search line and jumps as you type; Enter keeps the matches and
closes the line, Escape gives up. `n` and `N` walk the matches afterward,
and Escape in normal mode clears the highlighting. The match count sits at
the end of the line, and the search belongs to the tab, so switching tabs
switches what is highlighted.

## Prompt mode

When a page asks for the camera, the microphone, your location,
notifications or clipboard access, a question line appears and normal mode
becomes prompt mode: `y` allows, `n` and Escape deny, and nothing else
reaches the page until the question is answered. The answer is remembered
for the origin until the browser restarts — a denial included, so a refused
site cannot re-ask on every click. The camera and the microphone are
remembered separately, even though a page asking for both at once gets a
single allow-or-deny answer covering that request.

A question that arrives while you are typing waits: insert, command and find
keep their keys, and the prompt takes over on the way back through normal.
Everything not listed above is denied without asking, and fullscreen,
pointer lock and sanitized clipboard writes are granted without asking, as
in any other browser.

## Standard mode

With `[input] mode = "standard"`, there are no modes to learn. Every plain
key goes to the page, hints are off, and the mode badge is gone. A
permission question shows Allow and Deny buttons and does not take the
keyboard. Shortcuts work wherever focus is, even while typing in the
omnibox.

`Mod` is Cmd on macOS and Ctrl elsewhere.

| Keys                          | Action                           |
| ----------------------------- | -------------------------------- |
| `Mod+L`                       | Focus the omnibox                |
| `Mod+T`                       | New tab                          |
| `Mod+W`                       | Close active tab                 |
| `Mod+Shift+T`                 | Reopen the last closed tab       |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab              |
| `Mod+1` … `Mod+8`             | Go to tab 1 … 8                  |
| `Mod+9`                       | Go to the last tab               |
| `Mod+[` / `Mod+]`             | Back / forward                   |
| `Alt+Left` / `Alt+Right`      | Back / forward (not on macOS)    |
| `Mod+R`, `F5`                 | Reload                           |
| `Mod+F`                       | Find in page                     |
| `Mod+G` / `Mod+Shift+G`       | Next / previous match            |
| `Mod+=` / `Mod+-` / `Mod+0`   | Zoom in / out / reset            |
| `Mod+D`                       | Bookmark the page, or remove it  |
| `Mod+Shift+O`                 | Open the bookmarks panel         |
| `Mod+J`                       | Show or hide the downloads panel |
| `Mod+Shift+P`                 | Command line                     |
| `Mod+Alt+I`, `F12`            | DevTools                         |
| `Mod+Q`                       | Quit Kvist                       |

Copy, paste, undo and select all work as in any other app.

## Rebinding keys

The tables above are the defaults. Every key can be changed in
`config.toml`, in either mode. Map a key to a command line, as you would
type it after `:`. Aliases and arguments work. An empty string removes a key.

```toml
[keys.normal]
"J" = "tab.next"
"K" = "tab.prev"
"<C-d>" = "scroll.half-down"
"x" = "" # x does nothing now

[keys.chords]
"Mod+Shift+K" = "tab.close"
"Mod+1" = "tab.select 1"
```

The tables are `normal`, `insert`, `hint` and `prompt` for vim's modes, and
`chords`. A chord works in any mode and wherever focus is, even while you
type in the omnibox. Standard mode reads `chords` only. In vim mode,
`chords` is empty by default, and chords are checked before the keys of the
current mode.

**Notation.** The mode tables use vim notation. A plain character is one
key, and `G` is Shift+g. Named keys go in angle brackets: `<Esc>`, `<CR>`,
`<Tab>`, `<Space>`, `<lt>` (for `<`), `<F5>`, or a browser key name such
as `<ArrowLeft>`, `<Home>` or `<PageDown>`. The modifiers are `C-` (Ctrl),
`A-` or `M-` (Alt), `D-` (Cmd, or Super on Linux) and `S-` (Shift), as in
`<C-d>` or `<C-S-Tab>`. Chords are written `Mod+Shift+T`. `Mod` is Cmd on
macOS and Ctrl elsewhere, and the other modifiers are `Ctrl`, `Alt`,
`Shift` and `Meta`. A chord needs Ctrl, Alt or Meta unless it is a function
key, because a plain key would be taken from every text field. A modifier
on its own is never a key.

A symbol such as `+` matches whichever key types it, so `Mod++` works on
any layout. Write Shift only when it must be held: `Mod+Shift+1` is not
`Mod+1`, and it also matches the physical 1 key.

**Conflicts.** Kvist names each problem in the echo area, as it does for
any other config mistake:

- a command that does not exist, or a key it cannot read
- a key that hides longer ones: `g` alone means `gt` and `gg` can never be
  typed
- the same key spelled twice in one file, such as `<C-d>` and `<C-D>`; the
  later one wins
- a chord that hides a key of a mode, which then never fires

**Presets.** `[input] mode` names a preset. `vim` and `standard` are built
in. Put your own in `~/.config/kvist/keymaps/<name>.toml` and set
`mode = "<name>"`. `base` picks the engine and the default keys the preset
starts from. A preset with the same name as a built-in one replaces it.
`[keys]` in `config.toml` still goes on top. A name Kvist does not know
falls back to the recipe's preset, then to `vim`.

```toml
format = 1 # required
name = "Colemak"
description = "Vim keys moved for Colemak."
base = "vim"

[keys.normal]
"n" = "scroll.down"
"e" = "scroll.up"
"j" = "find.next"
"k" = "find.prev"
```

**Keys that stay fixed.** These are part of the control they belong to, and
cannot be rebound:

- arrows, Tab, Enter and Escape inside the omnibox, the command line, the
  find line, the palette, completion lists, the bookmarks panel and the
  setup wizard
- the letters hint labels are made of (`asdfghjkl`)
- Escape leaving a page's fullscreen, as in every browser; it does not stop
  the key from doing what it is bound to

Every command is listed with its description in `src/main/commands.ts`.
