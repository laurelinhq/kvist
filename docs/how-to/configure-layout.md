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

| Element      | Default region | Accepted regions                  | Default order | `visible = false` means                                    |
| ------------ | -------------- | --------------------------------- | ------------- | ---------------------------------------------------------- |
| `tabs`       | `top`          | any edge                          | 0             | no tab strip                                               |
| `omnibox`    | `top`          | top, bottom, floating, integrated | 1             | shown only while you use it (`Mod+L`)                      |
| `bookmarks`  | `bottom`       | any edge                          | 2             | nothing: the panel shows only while open (`Mod+Shift+O`)   |
| `downloads`  | `bottom`       | any edge                          | 3             | no popup while downloading; `:downloads` shows it          |
| `status`     | `bottom`       | any edge                          | 4             | command line, prompts and errors only                      |
| `find`       | `bottom`       | any edge                          | 5             | shown while you type; `Mod+G` and `Mod+Shift+G` still work |
| `completion` | `overlay`      | overlay only                      | 6             | no completion lists                                        |

A region the element does not accept is rejected with a message, and the
recipe's region or the default applies. For example, the URL bar cannot go left
or right on its own. To put it in a side column, put it
[in the tab strip](#put-the-url-field-in-the-tab-strip) and move the tabs.

Left and right run the full height of the window. Top and bottom sit above and
below the page, between them. The page takes the space that is left.

The page frame follows `--kv-content-radius`, which is why the page corners
match the panels. See [Theme tokens](../reference/theme-tokens.md).

## Summon a hidden element

Some elements hide themselves but still open when needed:

- The **omnibox** appears when you press `Mod+L`. In the tab strip, it
  appears there, before the tabs.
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

## Put the URL field in the tab strip

`region = "integrated"` puts the URL field inside the tab strip, before the
first tab. It saves a row, and the field stays where it is when you switch
tabs. The tab strip's own `region` decides where both go:

```toml
[layout.omnibox]
region = "integrated"

[layout.tabs]
region = "top" # or "bottom"
```

In a row, the field comes first and the tabs follow it. Its width stays the
same when you click it or when tabs crowd the row. Set it with `size`, or with
the `--kv-omnibox-integrated-width` token, which defaults to `32ch`. It never
takes more than 40% of the strip, so a narrow window or a wide `size` still
leaves room for tabs.

For a sidebar, move the tabs to a side. The field sits at the head of the
column and is as wide as the column. Set the column's width on the tabs:

```toml
[layout.omnibox]
region = "integrated"

[layout.tabs]
region = "left"
size = "30ch"
```

Press Escape to leave the field. While a completion list is open, the first
Escape closes the list and keeps you in the field. The second leaves it.

The field keeps the address, bookmark star, and zoom level. In vim mode, the
strip shows the current mode before the field. In a sidebar, the badge shares
a row with the macOS window buttons when there’s room, leaving the full width
for the address. For back, forward, reload, downloads, bookmarks, and DevTools,
use their keys instead; see
[Keybindings](../reference/keybindings.md). The omnibox's `order` has no
effect here. The tab strip's `order` places the strip.

`Mod+L` (or `o` in vim mode) focuses the field:

- If the strip is tucked away with `autohide`, the strip comes out with the
  field focused. It stays out while you type, even when the pointer leaves.
  Escape, Enter, or a click on the page lets it tuck away again.
- Hovering over a tucked strip does not move focus into the field.
- With `[layout.omnibox] visible = false`, the field shows in the strip only
  while you use it.
- With `[layout.tabs] visible = false`, the field has nowhere to show, so
  `Mod+L` opens the [command palette](#use-the-command-palette) at its normal
  width. `Mod+Shift+P` (or `:`) still opens the command line in the status
  row.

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

While the palette is closed, a visible status row shows the mode and the URL,
unless [the tab strip shows it](#show-the-address-in-the-tab-strip). The palette has its own view above the page, so `[layout.completion] visible =
false` does not hide its rows.

Style the palette with the `--kv-palette-*` tokens. The palette keeps its
draft while it is closed, so reopening it does not lose a half-typed URL.

### Show the address in the tab strip

The palette hides the URL until you summon it. To keep the current site in
view, as Arc does, turn on `address-in-tabs`:

```toml
[layout.omnibox]
region = "floating"
address-in-tabs = true
```

Or tick **Show address in tab strip** under Layout in `kvist://settings`.

A small button now sits in the tab strip, before the tabs and after the macOS
window buttons. It shows the site of the active tab: the host for a web page,
`kvist://newtab` for a local page, and the file name for a `file:` page. A
blank tab shows a placeholder. Hover over it for the full URL. Click it, or
focus it and press Enter or Space, to open the palette with the full URL
selected, as `Mod+L` does. `Mod+L`, `o`, and `:` work as before.

In a row the button is only as wide as the site name, up to the
`--kv-tabstrip-address-width` token (`24ch`). In a sidebar it is as wide as
the column. A site name too long for the button is cut short. The palette's
`size` does not change it.

While the strip shows the address, an idle status row shows nothing, so the
page keeps the full height. Prompts, messages, and errors still show there.
In vim mode, the strip shows the mode badge instead, unless
`[layout.status] visible = false`. In a row the badge sits just before the
button. In a sidebar, it sits above the address, beside the macOS window
buttons when there’s room. The address keeps its full width. In standard mode there is no badge.

The status row shows the mode and URL as before when the strip cannot hold
the address: with `[layout.tabs] visible = false`, or with `autohide`, since
a tucked strip shows nothing. The strip then shows no badge, even while it
peeks out.

The option is off by default. It does nothing unless the omnibox floats, so
a docked or integrated URL bar is unchanged.

## Where a completion list opens

A completion list opens away from the window edge its input sits on:

- The omnibox at the top opens its list downwards.
- The omnibox at the bottom opens its list upwards, with the first match
  nearest the bar. The arrow keys follow the rows, so Up moves away from the
  bar.
- An omnibox at the left or right opens towards the larger half of the window.
- A URL field in the tab strip opens away from the strip's edge. Its list is
  exactly as wide as the field, even in a narrow sidebar. Long rows are cut
  short rather than widening the list.

A list never scrolls sideways. When a list is narrower than about 48
characters, each row puts its URL or hint on a second line, under the title.

The list is drawn in an overlay view, sized from the input's measured
position. It never covers the input, so the input keeps its clicks.

## Check the result

Save `config.toml`. The layout changes as soon as the file parses. If the file
does not parse, Kvist keeps the last layout and shows the problem in the
status row.
