---
title: "Keybindings"
description: "The standard shortcuts, the vim keys, the notation, and the preset format."
order: 2
---

Kvist has two built-in input modes. `standard` uses the shortcuts of a usual
browser. `vim` adds modal keys. Recipes pick one: `modern` and `neobrutalism`
use `standard`, and `tui` uses `vim`. The default recipe is `modern`, so a
config with no recipe or mode uses `standard`. Set either mode with `[input]
mode` in `config.toml`.

To change a key, see [Rebind keys](../how-to/rebind-keys.md).

## Standard mode

Standard mode has no modes. Every plain key goes to the page, hints are off,
and the mode badge is gone. A permission question shows Allow and Deny buttons
and does not take the keyboard.

Shortcuts work wherever focus is, even while you type in the URL bar. `Mod` is
Cmd on macOS and Ctrl elsewhere.

| Key                | Command            | Action                                      |
| ------------------ | ------------------ | ------------------------------------------- |
| `Mod+T`            | `tab.new`          | New tab                                     |
| `Mod+W`            | `tab.close`        | Close the active tab                        |
| `Mod+Shift+T`      | `tab.reopen`       | Reopen the last closed tab                  |
| `Ctrl+Tab`         | `tab.next`         | Next tab                                    |
| `Ctrl+Shift+Tab`   | `tab.prev`         | Previous tab                                |
| `Mod+1` … `Mod+8`  | `tab.select`       | Go to tab 1 … 8                             |
| `Mod+9`            | `tab.select`       | Go to the last tab                          |
| `Mod+[`            | `nav.back`         | Back                                        |
| `Alt+Left`         | `nav.back`         | Back (not on macOS)                         |
| `Mod+]`            | `nav.forward`      | Forward                                     |
| `Alt+Right`        | `nav.forward`      | Forward (not on macOS)                      |
| `Mod+R`, `F5`      | `nav.reload`       | Reload                                      |
| `Mod+F`            | `find.open`        | Find in page                                |
| `Mod+G`            | `find.next`        | Next match                                  |
| `Mod+Shift+G`      | `find.prev`        | Previous match                              |
| `Mod+L`            | `focus.omnibox`    | Focus the URL bar                           |
| `Mod+Shift+P`      | `cmdline.open`     | Command line                                |
| `Mod+D`            | `bookmark.toggle`  | Bookmark the page, or remove it             |
| `Mod+Shift+O`      | `bookmarks.open`   | Open the bookmarks panel                    |
| `Mod+J`            | `downloads.toggle` | Keep the downloads panel open, or let it go |
| `Mod+=`, `Mod++`   | `zoom.in`          | Zoom in                                     |
| `Mod+-`            | `zoom.out`         | Zoom out                                    |
| `Mod+0`            | `zoom.reset`       | Reset the zoom                              |
| `Mod+,`            | `app.settings`     | Open Kvist settings                         |
| `Mod+Alt+I`, `F12` | `app.devtools`     | DevTools                                    |
| `Mod+Q`            | `app.quit`         | Quit Kvist                                  |

Copy, paste, undo, and select all work as in any other app. Standard mode reads
only the `chords` key table. To copy the page URL, clear finished downloads, or
cancel a transfer, use the command line: see [Commands](commands.md).

## Vim mode

Vim mode has six modes:

| Mode      | What it is                                          |
| --------- | --------------------------------------------------- |
| `normal`  | Keys are commands.                                  |
| `insert`  | Typing goes to a focused field or the page.         |
| `command` | A `:` line at the bottom. Runs a command on submit. |
| `hint`    | Labels are on the page. Typing a label follows it.  |
| `find`    | A `/` line that searches the page as you type.      |
| `prompt`  | A permission question waits for an answer.          |

By default, Escape leaves insert and hint mode for normal mode. Escape in
normal mode clears the find highlighting. In command and find mode, the input
owns its own Escape. In prompt mode, Escape denies the question.

Each of those is a binding in its mode, except the input's own Escape in
command and find mode, which belongs to the control. Fixed keys are listed
below.

### Normal mode

| Key     | Command                | Action                                      |
| ------- | ---------------------- | ------------------------------------------- |
| `t`     | `tab.new`              | New tab                                     |
| `x`     | `tab.close`            | Close the active tab                        |
| `X`     | `tab.reopen`           | Reopen the last closed tab                  |
| `gt`    | `tab.next`             | Next tab                                    |
| `gT`    | `tab.prev`             | Previous tab                                |
| `H`     | `nav.back`             | Back                                        |
| `L`     | `nav.forward`          | Forward                                     |
| `r`     | `nav.reload`           | Reload                                      |
| `j`     | `scroll.down`          | Scroll down                                 |
| `k`     | `scroll.up`            | Scroll up                                   |
| `d`     | `scroll.half-down`     | Scroll half a screen down                   |
| `u`     | `scroll.half-up`       | Scroll half a screen up                     |
| `gg`    | `scroll.top`           | Scroll to the top                           |
| `G`     | `scroll.bottom`        | Scroll to the bottom                        |
| `f`     | `hints.show`           | Hint mode: label links, buttons, and fields |
| `/`     | `find.open`            | Find mode: search the page                  |
| `n`     | `find.next`            | Next match                                  |
| `N`     | `find.prev`            | Previous match                              |
| `<Esc>` | `find.clear`           | Clear the match highlighting                |
| `i`     | `insert.enter`         | Insert mode: type into the page             |
| `o`     | `focus.omnibox`        | Insert mode, focused on the URL bar         |
| `:`     | `cmdline.open`         | Command mode                                |
| `y`     | `clipboard.yank`       | Copy the page URL                           |
| `p`     | `clipboard.open`       | Open the copied URL                         |
| `P`     | `clipboard.openNewTab` | Open the copied URL in a new tab            |
| `zi`    | `zoom.in`              | Zoom in                                     |
| `zo`    | `zoom.out`             | Zoom out                                    |
| `z0`    | `zoom.reset`           | Reset the zoom                              |
| `B`     | `bookmark.toggle`      | Bookmark the page, or remove it             |
| `gb`    | `bookmarks.open`       | Open the bookmarks panel                    |

### Insert mode

| Key     | Command        | Action                |
| ------- | -------------- | --------------------- |
| `<Esc>` | `insert.leave` | Return to normal mode |

### Hint mode

| Key     | Command      | Action          |
| ------- | ------------ | --------------- |
| `<Esc>` | `hints.hide` | Give up hinting |

Labels come from the home row letters `asdfghjkl`. Every label has the same
length, so no label is a prefix of another and a match fires as soon as its
last key lands. Only what is visible on screen gets a label. Scroll first,
then hint.

A hint on a text field focuses it and enters insert mode.

### Prompt mode

| Key     | Command        | Action |
| ------- | -------------- | ------ |
| `y`     | `prompt.allow` | Allow  |
| `n`     | `prompt.deny`  | Deny   |
| `<Esc>` | `prompt.deny`  | Deny   |

Nothing else reaches the page until the question is answered. The answer is
remembered for the origin until the browser restarts, denials included. The
camera and the microphone are remembered separately, even when one question
asks for both.

A question that arrives while you type waits. Insert, command, and find keep
their keys, and the prompt takes over on the way back through normal mode.

Unlisted permissions are denied without asking. Fullscreen, pointer lock, and
sanitized clipboard writes are granted without asking, as in other browsers.

## Notation

The vim tables use vim notation. A plain character is one key, and `G` is
Shift+g. Named keys go in angle brackets: `<Esc>`, `<CR>`, `<Tab>`, `<Space>`,
`<lt>` for `<`, `<F5>`, or a browser key name such as `<ArrowLeft>`, `<Home>`,
or `<PageDown>`.

Modifiers are `C-` (Ctrl), `A-` or `M-` (Alt), `D-` (Cmd, or Super on Linux),
and `S-` (Shift), as in `<C-d>` or `<C-S-Tab>`.

Chords are written `Mod+Shift+T`. `Mod` is Cmd on macOS and Ctrl elsewhere. The
other modifiers are `Ctrl`, `Alt`, `Shift`, and `Meta`. A chord needs Ctrl, Alt,
or Meta unless its key is a function key, because a plain key would be taken
from every text field. A modifier on its own is never a key.

A symbol such as `+` matches whichever key types it, so `Mod++` works on any
layout. Write Shift only when it must be held: `Mod+Shift+1` is not `Mod+1`,
and it also matches the physical 1 key.

## Preset files

`[input] mode` names a preset. `vim` and `standard` are built in. Your own live
in `~/.config/kvist/keymaps/<name>.toml`.

A chord preset:

```toml
format = 1 # required
name = "My keys"
description = "A few changes to the standard keys."
base = "standard"

[keys.chords]
"Mod+Shift+K" = "tab.close"
```

A vim preset:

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

| Key           | Required | What it does                                                                                                 |
| ------------- | -------- | ------------------------------------------------------------------------------------------------------------ |
| `format`      | yes      | Must be `1`. An unknown format skips its bindings, not the preset. `base` still applies, or `vim` if absent. |
| `name`        | no       | A display name.                                                                                              |
| `description` | no       | A line for the settings page.                                                                                |
| `base`        | no       | The engine and default keys to start from: `vim` or `standard`.                                              |
| `[keys]`      | no       | Bindings over the base.                                                                                      |

`base` defaults to `vim`. `[keys]` in `config.toml` still goes on top of the
preset. A preset with the same name as a built-in one replaces it. A name Kvist
does not know falls back to the recipe's preset, then to `vim` if that preset
is also unknown.

Preset names use lowercase letters, digits, and `-`.

## Fixed keys

These keys belong to the control they work in, and cannot be rebound:

- Arrows, Tab, Enter, and Escape inside the omnibox, the command line, the find
  line, the palette, completion lists, the bookmarks panel, and the setup
  wizard.
- The letters hint labels are made of: `asdfghjkl`.
- Escape leaving a page's fullscreen. It does not stop the key from also doing
  its bound action.

## Conflicts

Kvist reports each conflict in the status row:

| Conflict                                                 | Result                      |
| -------------------------------------------------------- | --------------------------- |
| A command that does not exist, or a key it cannot read.  | The binding is ignored.     |
| A key that hides a longer one, such as `g` and `gt`.     | The longer key never fires. |
| The same key spelled twice, such as `<C-d>` and `<C-D>`. | The later one wins.         |
| A chord that hides a modal key.                          | The modal key never fires.  |

The settings page shows the same conflicts beside each command.
