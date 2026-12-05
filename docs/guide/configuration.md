---
title: "Configuration"
description: "config.toml, the first-run wizard, layout, downloads and bookmarks."
order: 4
---

Kvist reads from `~/.config/kvist/` (or `$XDG_CONFIG_HOME/kvist/`); it's
yours to hand-edit. Kvist writes there in a few cases only. `:recipe`,
`:colorscheme` and `:appearance` each set their own line in `config.toml` and
leave the rest of the file as it was. The setup wizard and `kvist://settings`
save the choices they show (see below). Changes are picked up live, no restart
needed.

## First run

On a new install, Kvist opens a short setup wizard over the first page. It
asks for a recipe, a colorscheme and light or dark, the keys (vim or
standard), where the URL bar goes, where tabs go and how dense the chrome is,
and a search engine. The chrome around
the wizard shows each choice as you make it. Nothing is saved until you
finish.

It works from the keyboard alone: arrow keys pick, Enter moves on, and Escape
goes back. Going back keeps your choices.

Finish writes a `config.toml` holding the recipe and only the choices that
differ from it, so a later `:recipe` still changes the rest. Density goes in
`config.css` as `--kv-density`, and only when that file does not exist yet.
Skip writes the `modern` recipe alone, so someone who has never used vim gets
the usual browser keys. Neither ever replaces a file that is already there.

The wizard only appears when there is no `config.toml` and no Kvist data
yet, so an upgrade never shows it.

## `config.toml`

```toml
recipe = "tui" # the look and defaults to start from. See the Recipes page.
colorscheme = "rose-pine" # optional: the recipe's own when absent. See the Colorschemes page.
appearance = "dark" # optional: "dark", "light" or "system"; the recipe's own when absent
homepage = "https://example.com"
adblock = true # ad and tracker blocking

# Where an omnibox input that is not a URL goes. {q} is replaced with the
# encoded query; without it Kvist searches DuckDuckGo.
# search = "https://duckduckgo.com/?q={q}"

[tabs]
focus-page = true # hand keyboard focus to the page after a tab switch

# "vim" (the default), "standard" for the usual browser shortcuts, or a
# preset of your own. See "Rebinding keys" on the Keybindings page.
[input]
mode = "vim"

# Your own keys, over the preset's.
# [keys.normal]
# "J" = "tab.next"

# Where each part of the chrome sits. See "Layout" below.
[layout.tabs]
region = "left" # vertical tabs; "top" is the default

# Where downloads are saved. Without it Kvist follows $XDG_DOWNLOAD_DIR, and
# falls back to ~/Downloads.
[downloads]
# dir = "~/downloads"

# New tab page: quick links, and an optional clock timezone (IANA name or
# "UTC±n"). Without it the clock shows your system timezone.
[newtab]
# timezone = "Europe/Stockholm"

[[newtab.links]]
name = "github"
url = "https://github.com"

[[newtab.links]]
name = "youtube"
url = "https://youtube.com"
```

Anything missing or invalid falls back to the default. A broken file keeps
the last config that parsed instead of reverting to defaults out from under
you.

## Layout

Each part of the chrome has a `[layout.<element>]` table:

```toml
[layout.tabs]
region = "left" # top, bottom, left or right
order = 0 # sorts the elements inside one region
size = "30ch" # width at the left or right, height at the top or bottom
visible = true
autohide = false # tabs only: tuck into a thin edge until needed
```

Left and right run the full height of the window. Top and bottom sit above
and below the page, between them. Leave a field out to keep its default.
An element you move keeps its default order, so you rarely need `order`.
Changes apply as soon as you save the file.

| Element      | Default | Can go                | `visible = false` means                           |
| ------------ | ------- | --------------------- | ------------------------------------------------- |
| `tabs`       | top     | any edge              | no tab strip                                      |
| `omnibox`    | top     | top, bottom, floating | shown only while you use it (`o`)                 |
| `bookmarks`  | bottom  | any edge              | no change: it only shows while open (`gb`)        |
| `downloads`  | bottom  | any edge              | no popup while downloading; `:downloads` shows it |
| `status`     | bottom  | any edge              | command line, prompts and errors only             |
| `find`       | bottom  | any edge              | shown while you type; `n` and `N` still work      |
| `completion` | overlay | overlay               | no completion lists                               |

`status` is the row that the command line, prompts and messages share.
Hidden, it drops info messages but still shows errors. The tab strip, and
every panel and line, runs vertically at the left or right and horizontally
at the top or bottom. `tabs.orientation` is gone: use `[layout.tabs] region`
instead.

A completion list opens away from the window edge its input sits on. With
the omnibox at the bottom, its list opens upwards, with the first match
nearest the bar, and the arrow keys follow the rows: Up moves away from the
bar.

### Command palette

```toml
[layout.omnibox]
region = "floating"
size = "100ch" # optional: the palette's width
```

A floating omnibox is a command palette, like Arc's. There is no bar. `o`
opens a box over the page with the current URL selected. Type a URL, a
search, or part of an open tab's title, bookmark or history entry, then press
Enter. `:` opens the same box with a colon, and a leading colon turns it into
the command line, with command completion. Escape, or a click anywhere
outside the box, closes it.

While the palette is closed, an idle status line shows the mode and the URL.
Style the palette with the `--kv-palette-*` tokens. `[layout.completion]
visible = false` does not hide the palette's rows, because the rows are the
palette.

With `autohide = true`, the tab strip shrinks to a thin edge. Hover over the
edge to bring it back. It also shows for a moment when you open, close or
switch tabs. The page resizes to make room. `--kv-tabstrip-edge-size` and
`--kv-tabstrip-edge-bg` style the edge.

## Downloads

Downloads save without a dialog, to `$XDG_DOWNLOAD_DIR` or `~/Downloads`
unless `[downloads] dir` says otherwise, and an existing file is never
overwritten — a second copy lands as `name-1.ext`.

A `downloads` panel appears in the chrome while anything is transferring and
lingers a few seconds after the last one stops, so a fast download still
reports where it went. A transfer in flight shows a bar, percentage, received
of total, rate and ETA — a state colour tells them apart at a glance: warning
while moving, accent-alt once done, danger when cancelled or interrupted.
Each live row carries an `x` button that cancels it.

`:downloads` pins the panel open on top of that, to look over the finished and
interrupted ones, and unpins it again — it does not hide a panel that a live
transfer or the linger is holding up. `:downloads.clear` forgets the downloads
that have stopped, leaving anything still transferring in the list.
`:downloads.cancel` stops the newest transfer still moving, and
`:downloads.cancel 2` stops the second row as the panel shows it — the panel
displays no ids, so a row position is the only thing there is to point at.

## Bookmarks

`B` bookmarks the page, and pressing it again removes every bookmark the page
has. `gb` or `:bookmarks` opens a `bookmarks` panel, newest first, with the
keyboard in its filter. Typing narrows the list by title or URL.

| Key                   | Action                         |
| --------------------- | ------------------------------ |
| Down, Tab, Ctrl-n     | Next row                       |
| Up, Shift-Tab, Ctrl-p | Previous row                   |
| Enter                 | Open the row in the active tab |
| Shift-Delete          | Delete the row                 |
| Escape                | Close the panel                |

A click opens a row too, and each row's `x` button deletes it. Opening a
bookmark closes the panel and hands the keyboard back to the page.
