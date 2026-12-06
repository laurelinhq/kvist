---
title: "Recipes"
description: "The built-in looks, modern, neobrutalism and tui, and how to write your own."
order: 7
---

A recipe is a starting point: a shape and style, plus defaults for colours,
input and layout.
Pick one with `recipe = "<name>"` in `config.toml`, or switch live with
`:recipe <name>`. Three are built in: `modern`, `neobrutalism` and `tui`.

`modern` is what a new install gets when you skip the setup wizard. It is
for people who come from a usual browser, or from Arc. It uses the usual
browser keys (vim is off), with tabs and the URL bar on top. Tabs are rounded
pills, the URL bar is a field of its own with buttons for downloads and
bookmarks, and the page sits in a rounded frame. Icons are Lucide line
icons, the font is your system font, and the colours are the `violet`
colorscheme. It follows your OS between light and dark; set `appearance` to
pin one. On macOS the traffic lights sit in the tab strip.

`neobrutalism` is loud and flat: thick ink borders, hard offset shadows,
bright yellow, pink and blue fills, and a heavy system font. Buttons and tabs
lift under the pointer and sink when pressed. It uses the usual browser keys,
with tabs on top and the URL bar at the bottom, so completion lists open
upwards. Its colours are the `riso` colorscheme: cream when light, graphite
when dark, with near-black ink borders and shadows in both. It follows your
OS; set `appearance` to pin one.

`tui` gives Kvist its TUI look: the `rose-pine` colorscheme in dark, a
monospace font, and framed panels with labels in their borders. It uses vim keys, with the tabs and the URL bar on top. A
`config.toml` with no `recipe` line gets `tui`, so an upgrade looks and
behaves as before, and so does an unknown recipe name.

A recipe is a pair of files in `~/.config/kvist/recipes/`. A user recipe
with the same name as a built-in one replaces it.

- `<name>.css`, required. It goes in `@layer kvist.recipe` and should only set
  tokens (see [Theme tokens](theming.md#theme-tokens)). Leave `--kv-color-*` and
  `color-scheme` to a colorscheme, so the recipe works with any of them.
- `<name>.toml`, optional. It sets defaults for `colorscheme`, `appearance`,
  `[input]` and `[layout]`:

```toml
format = 1 # required
name = "Modern"
description = "Familiar shortcuts, tabs on top."
colorscheme = "violet"
appearance = "system"

[input]
mode = "standard"

[layout.tabs]
region = "top"
```

Names use lowercase letters, digits and `-`. Your `config.toml` and
`config.css` sit on top of the recipe, so switching recipes never loses what
you set yourself. Editing the recipe in use restyles live.
