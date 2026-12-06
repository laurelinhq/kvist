---
title: "Configure the layout"
description: "Move, size, hide, and auto-hide every part of the chrome."
order: 1
---

Every part of the chrome sits in a region of the window. You choose the
region, the order, the size, and whether the part shows. Edit `config.toml`
and save, or change the same fields in [the settings page](edit-settings.md).

## Place an element

Each element has a table named `[layout.<element>]`:

```toml
[layout.tabs]
region = "left"
size = "30ch"
order = 0
visible = true
autohide = false
```

| Field      | Default             | What it does                                                        |
| ---------- | ------------------- | ------------------------------------------------------------------- |
| `region`   | see the table below | Which edge the element sits on: `top`, `bottom`, `left`, `right`.   |
| `order`    | see the table below | Sorts elements inside one region. Lower numbers come first.         |
| `size`     | the theme's size    | Thickness across the region: width at a side, height at an edge.    |
| `visible`  | `true`              | `false` hides the element, unless the element has something urgent. |
| `autohide` | `false`             | Tabs only: tuck the strip into a thin edge until it is needed.      |

Leave a field out to keep its default. A table that sets only `size` keeps
the region, order, and visibility from the defaults or from the recipe.

`size` accepts `px`, `ch`, `em`, `rem`, `%`, `vw`, and `vh`. Any other unit is
rejected, and the recipe's size or the default applies.

`order` sorts only inside one region. Two elements with the same order fall
back to their default order. You rarely need to set it: an element keeps its
default order when it moves.

## What each element supports

| Element      | Default region | Accepted regions      | Default order | `visible = false` means                                    |
| ------------ | -------------- | --------------------- | ------------- | ---------------------------------------------------------- |
| `tabs`       | `top`          | any edge              | 0             | no tab strip                                               |
| `omnibox`    | `top`          | top, bottom, floating | 1             | shown only while you use it (`Mod+L`)                      |
| `bookmarks`  | `bottom`       | any edge              | 2             | nothing: the panel shows only while open (`Mod+Shift+O`)   |
| `downloads`  | `bottom`       | any edge              | 3             | no popup while downloading; `:downloads` shows it          |
| `status`     | `bottom`       | any edge              | 4             | command line, prompts and errors only                      |
| `find`       | `bottom`       | any edge              | 5             | shown while you type; `Mod+G` and `Mod+Shift+G` still work |
| `completion` | `overlay`      | overlay only          | 6             | no completion lists                                        |

A region the element does not accept is rejected with a message, and the
recipe's region or the default applies. For example, the URL bar cannot go left
or right.

Left and right run the full height of the window. Top and bottom sit above and
below the page, between them. The page takes the space that is left.

The page frame follows `--kv-content-radius`, which is why the page corners
match the panels. See [Theme tokens](../reference/theme-tokens.md).

## Summon a hidden element

Some elements hide themselves but still open when needed:

- The **omnibox** appears when you press `Mod+L`.
- The **status** row still shows prompts and errors while hidden. It drops
  ordinary messages.
- The **find** line appears when `Mod+F` opens it. Match highlighting stays off
  when the element is hidden.
- The **downloads** panel appears when you run `:downloads`, even while
  `visible = false`.
- The **bookmarks** panel shows only while open, so `visible` changes nothing.

## Tuck the tab strip away

`autohide = true` on tabs shrinks the strip to a thin edge. Hover over the
edge to bring the strip back. It also shows for two seconds when you open,
close, or switch a tab. The strip waits a moment after the pointer leaves, so
crossing the edge does not flicker.

The page resizes to make room. Style the edge with
`--kv-tabstrip-edge-size` and `--kv-tabstrip-edge-bg`.

```toml
[layout.tabs]
autohide = true
```

Moving the tab strip mounts it in the new region, and the window buttons follow
it.

## Use the command palette

A floating omnibox is a command palette, in the style of Arc:

```toml
[layout.omnibox]
region = "floating"
size = "80ch" # the palette's width
```

There is no bar while the palette is closed. Press `Mod+L` to open a box over
the page with the current URL selected. Type a URL, a search, or part of an
open tab's title, bookmark, or history entry, then press Enter.

Press `Mod+Shift+P` to open the same box with a colon. A leading colon turns it
into the command line, with command completion. Escape, or a click outside the
box, closes it.

While the palette is closed, a visible status row shows the mode and the URL.
The palette has its own view above the page, so `[layout.completion] visible =
false` does not hide its rows.

Style the palette with the `--kv-palette-*` tokens. The palette keeps its
draft while it is closed, so reopening it does not lose a half-typed URL.

## Where a completion list opens

A completion list opens away from the window edge its input sits on:

- The omnibox at the top opens its list downwards.
- The omnibox at the bottom opens its list upwards, with the first match
  nearest the bar. The arrow keys follow the rows, so Up moves away from the
  bar.
- An omnibox at the left or right opens towards the larger half of the window.

The list is drawn in an overlay view, sized from the input's measured
position. It never covers the input, so the input keeps its clicks.

## Check the result

Save `config.toml`. The layout changes as soon as the file parses. If the file
does not parse, Kvist keeps the last layout and shows the problem in the
status row.
