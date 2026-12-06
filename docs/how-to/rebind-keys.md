---
title: "Rebind keys"
description: "Change any key, add chords, and write your own key preset."
order: 3
---

Every key is a binding to a command. You can change a key, remove it, or add a
new one, in either input mode.

## Change a key in config.toml

Map a key to a command line, written as you would type it after `:`. Aliases
and arguments work.

```toml
[keys.chords]
"Mod+Shift+K" = "tab.close"
"Mod+1" = "tab.select 1"

[keys.normal]
"J" = "tab.next"
"K" = "tab.prev"
"<C-d>" = "scroll.half-down"
"x" = "" # removes x
```

The tables are `chords`, plus `normal`, `insert`, `hint`, and `prompt` for
vim's modes.

A key in a mode table fires only in that mode. A chord works in any mode and
wherever focus is, even while you type in the omnibox. Standard mode reads
only `chords`. In vim mode, `chords` is empty by default.

Chords are checked before the keys of the current mode, so a chord with the
same key hides the modal binding. Kvist reports that conflict.

## Write a key name

The mode tables use vim notation:

- A plain character is one key. `G` is Shift+g.
- Named keys go in angle brackets: `<Esc>`, `<CR>`, `<Tab>`, `<Space>`, `<lt>`
  for `<`, `<F5>`, or a browser key name such as `<ArrowLeft>`, `<Home>`, or
  `<PageDown>`.
- Modifiers are `C-` (Ctrl), `A-` or `M-` (Alt), `D-` (Cmd, or Super on
  Linux), and `S-` (Shift). For example `<C-d>` or `<C-S-Tab>`.

Chords use a different spelling: `Mod+Shift+T`. `Mod` is Cmd on macOS and Ctrl
elsewhere. The other modifiers are `Ctrl`, `Alt`, `Shift`, and `Meta`. A chord
needs Ctrl, Alt, or Meta unless its key is a function key. Without one, it
would take a plain key away from every text field.

A symbol such as `+` matches whichever key types it, so `Mod++` works on any
layout. Write Shift only when it must be held: `Mod+Shift+1` is not `Mod+1`.
It also matches the physical 1 key.

A modifier on its own is never a key.

## Read the conflicts

Kvist names each problem in the status row, as it does for any other config
mistake:

- A command that does not exist, or a key it cannot read.
- A key that hides a longer one. If `g` alone is bound, `gt` and `gg` can never
  be typed.
- The same key spelled twice in one file, such as `<C-d>` and `<C-D>`. The
  later one wins.
- A chord that hides a key of a mode. The modal key then never fires.

The settings page lists every command with its live keys and conflicts. Open it
with `:settings`.

## Write a preset

`[input] mode` names a preset. `vim` and `standard` are built in. Put your own
in `~/.config/kvist/keymaps/<name>.toml` and set
`mode = "<name>"`.

`base` picks the engine and the default keys the preset starts from. Your
`[keys]` goes on top. A preset with the same name as a built-in one replaces
it.

```toml
format = 1 # required
name = "My keys"
description = "A few changes to the standard keys."
base = "standard"

[keys.chords]
"Mod+Shift+K" = "tab.close"
```

A preset that starts from `vim` can also set the modal tables. See
[Keybindings](../reference/keybindings.md#preset-files) for an example.

Preset names use lowercase letters, digits, and `-`. `[keys]` in
`config.toml` still goes on top of the preset. A name Kvist does not know falls
back to the recipe's preset, then to `vim`.

The file's `format` must be `1`. A file with an unknown format is skipped, and
its base keys stay as they were.

## Keys that stay fixed

These keys belong to the control they work in, and cannot be rebound:

- Arrows, Tab, Enter, and Escape inside the omnibox, the command line, the find
  line, the palette, completion lists, the bookmarks panel, and the setup
  wizard.
- The letters hint labels are made of: `asdfghjkl`.
- Escape leaving a page's fullscreen, as in every browser. It does not stop the
  key from doing its bound action.

## See also

- [Keybindings reference](../reference/keybindings.md): every default key and
  the notation rules.
- [Commands reference](../reference/commands.md): every command and alias.
