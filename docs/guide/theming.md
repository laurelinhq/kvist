---
title: "Theming"
description: "config.css, the three-tier token system, icons and the new tab page."
order: 6
---

## `config.css`

Everything Kvist ships lives inside `@layer kvist.reset | tokens | recipe |
colorscheme | components`. Your `config.css` is injected unlayered, and
unlayered styles always beat layered ones in CSS regardless of selector
specificity. So any rule you write there overrides Kvist's own styling,
without needing to fight it on specificity or reach for `!important`. Kvist
never writes to `config.css`: it is yours. A recipe's CSS goes in the `recipe`
layer and a colorscheme's in the `colorscheme` layer, both under your file
(see [Recipes](recipes.md) and [Colorschemes](colorschemes.md)).

### Theme tokens

The theme is a three-tier token system:

- **palette**: `--kv-color-*`, what colour things are. A
  [colorscheme](colorschemes.md) sets these, so swapping one reskins the whole
  browser.
- **metrics**: font, density, spacing, borders, radii, shadows and focus
  (`--kv-border-width`, `--kv-radius`, `--kv-shadow-raised`, and so on).
  Swap these to change the style: flat, bordered, hard shadows or soft ones.
- **parts**: per-component tokens built from the two tiers above
  (`--kv-tab-active-bg`, `--kv-panel-border`, and so on). Override one to
  change a single element without disturbing anything else.

Ships with [Rosé Pine](https://rosepinetheme.com/) in dark and Rosé Pine Dawn
in light. See [`src/shared/styles/tokens.css`](../../src/shared/styles/tokens.css)
for the full token list.

```css
:root {
  color-scheme: light; /* "dark" (the default), "light", or "light dark" to follow the OS */
  --kv-density: 0.85; /* scales control heights and panel padding */
  --kv-radius: 6px; /* panels and menus; --kv-radius-control for tabs and rows */
  --kv-border-width: 3px;
  --kv-shadow-raised: 4px 4px 0 var(--kv-color-shadow);
  --kv-color-accent: light-dark(#aa5500, #ff8800); /* light value, dark value */
}
```

`color-scheme` picks the light or dark value of every palette colour.
`appearance` in `config.toml` sets it for you; `config.css` still wins. It
changes Kvist's own UI only: websites keep following your OS setting. A plain
value applies in both schemes; use `light-dark(light, dark)` to set one per
scheme.

| Metric family   | Tokens                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| Font            | `--kv-font-family`, `--kv-font-size`, `--kv-font-weight`, `--kv-font-weight-strong`                           |
| Density         | `--kv-density`, and `--kv-control-height` built from it                                                       |
| Space           | `--kv-space`, `--kv-space-sm`, `--kv-gap`, `--kv-chrome-inset`                                                |
| Border          | `--kv-border-width`, `--kv-border-style`, `--kv-border-color`, `--kv-separator-width`                         |
| Radius          | `--kv-radius` (panels, menus), `--kv-radius-control` (tabs, rows, badges, bars)                               |
| Shadow          | `--kv-shadow-raised`, `--kv-shadow-lifted`, `--kv-shadow-pressed`, `--kv-shadow-inset`, `--kv-shadow-overlay` |
| Focus and state | `--kv-focus-outline`, `--kv-disabled-opacity`                                                                 |
| Icons           | `--kv-icon-style`, `--kv-icon-size`                                                                           |
| Motion          | `--kv-motion-duration`, `--kv-lift-transform`, `--kv-sink-transform`                                          |

Shadows next to the page only show inside `--kv-chrome-inset`, because the
page is drawn above the chrome. The completion list has room for its shadow
(`--kv-completion-shadow`) on every side but the one that meets its input.

The page's corners follow `--kv-content-radius`, less the frame's border and
padding, so a rounded frame gets a rounded page. A page in full screen is
square.

Buttons and tabs move by `--kv-lift-transform` under the pointer and by
`--kv-sink-transform` while pressed. Both are `none` unless a recipe sets
them, and `neobrutalism` sets them back to `none` when your OS asks for
reduced motion.

### Icons

Every icon is a token. `--kv-icon-style: glyph` draws each one as a text
character, as `tui` does. `--kv-icon-style: image` draws the picture in its
`--kv-icon-<role>` token instead, as `modern` does. The pictures that ship are
[Lucide](https://lucide.dev) icons (ISC licence), in
[`src/shared/styles/icons.css`](../../src/shared/styles/icons.css).

Swap one icon by setting its token to any CSS image:

```css
:root {
  --kv-icon-close: url("data:image/svg+xml,…");
  --kv-icon-size: 18px;
}
```

The icon takes the colour of the text around it. The roles are listed in
[`src/shared/icons/roles.ts`](../../src/shared/icons/roles.ts).

### Window buttons

`--kv-window-controls-display: flex` puts the window's own buttons at the
outer end of the tab strip. On macOS these are the native traffic lights, in
a gap `--kv-window-controls-native-width` wide. On Linux and Windows Kvist
draws minimize, maximize and close buttons. `none`, the default under `tui`,
leaves them out. With the tab strip hidden or tucked away there are no
buttons.

### New tab page

`--kv-newtab-style` picks the new tab page's layout. `dashboard` is the framed
clock, quick links and scratchpad. `start` is a large clock, a search field
and the quick links as tiles. The search field uses your `search` engine, as
the URL bar does.

### Renamed tokens

The palette now names roles instead of Rosé Pine colours. The old names are
gone, so update a `config.css` that sets them:

| Old                                                     | New                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------- |
| `--kv-color-base`                                       | `--kv-color-bg` (text on an accent: `--kv-color-on-accent`) |
| `--kv-color-surface`                                    | `--kv-color-bg-raised`                                      |
| `--kv-color-overlay`                                    | `--kv-color-bg-selected` (borders: `--kv-color-border`)     |
| `--kv-color-highlight-med`                              | `--kv-color-bg-track`                                       |
| `--kv-color-highlight-low`, `--kv-color-highlight-high` | removed                                                     |
| `--kv-color-text`                                       | `--kv-color-fg`                                             |
| `--kv-color-subtle`                                     | `--kv-color-fg-dim`                                         |
| `--kv-color-muted`                                      | `--kv-color-fg-faint`                                       |
| `--kv-permission-*`                                     | `--kv-prompt-*`                                             |

`--kv-panel-border`, `--kv-menu-border` and `--kv-completion-border` are now
whole borders (`2px solid …`). Set the colour alone with
`--kv-panel-border-color`, `--kv-menu-border-color` or
`--kv-completion-border-color`.
