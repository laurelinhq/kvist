---
title: "Theme the chrome"
description: "Change colours, metrics, icons, window buttons, and the new tab page from config.css."
order: 2
---

Kvist draws its own chrome, so you can restyle all of it from one CSS file.
This page covers the parts users change most. For the full token list, see
[Theme tokens](../reference/theme-tokens.md).

## Where the CSS goes

Kvist reads `~/.config/kvist/config.css`, or
`$XDG_CONFIG_HOME/kvist/config.css` when that variable is set. Your rules are
injected without a layer. Kvist's own rules all sit inside layers, and an
unlayered rule beats a layered one whatever the selectors say. So your file
always wins, and you never need `!important` or a longer selector.

Kvist ships its styles in this order:

```css
@layer kvist.reset, kvist.tokens, kvist.recipe, kvist.colorscheme, kvist.components;
```

The `recipe` layer holds a recipe's CSS. The `colorscheme` layer holds a
palette. Both sit under your file.

Kvist touches `config.css` in two cases. A save from the settings page
replaces the block marked `/* kvist:settings:start */` through
`/* kvist:settings:end */`. It removes the old block and appends the new one at
the end of the file, so an earlier `:root` rule for the same token can lose to
the managed value. No block remains when every override is blank. Everything
outside the block is yours, and Kvist never changes it. The first-run wizard
also creates the file when it does not exist yet and you pick a density other
than normal.

## Change a token

The theme is three tiers:

- **Palette.** `--kv-color-*` says what colour things are. A
  [colorscheme](write-a-colorscheme.md) sets these.
- **Metrics.** Font, density, spacing, border, radius, shadow, and motion.
  Change these to make the chrome flat, bordered, or loud.
- **Parts.** Per-component tokens built from the other two tiers, such as
  `--kv-tab-active-bg` and `--kv-panel-border`. Change one to restyle one
  element.

A small example:

```css
:root {
  color-scheme: dark; /* dark, light, or light dark to follow the OS */
  --kv-font-family: "Iosevka", monospace;
  --kv-density: 0.85; /* scales control heights and panel padding */
  --kv-radius: 6px; /* panels and menus */
  --kv-radius-control: 4px; /* tabs, rows, and badges */
  --kv-border-width: 3px;
  --kv-shadow-raised: 4px 4px 0 var(--kv-color-shadow);
  --kv-color-accent: light-dark(#aa5500, #ff8800);
}
```

`color-scheme` chooses the light or dark value of every palette colour.
`appearance` in `config.toml` sets it for you. `config.css` still wins.
Websites keep following your OS setting; this affects Kvist's chrome only.

A plain colour value applies in both schemes. Use
`light-dark(<light>, <dark>)` to set one value per scheme.

## Metric families

| Family       | Tokens                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| Font         | `--kv-font-family`, `--kv-font-size`, `--kv-font-weight`, `--kv-font-weight-strong`                              |
| Density      | `--kv-density`, and `--kv-control-height` built from it                                                          |
| Space        | `--kv-space`, `--kv-space-sm`, `--kv-gap`, `--kv-chrome-inset`                                                   |
| Border       | `--kv-border-width`, `--kv-border-style`, `--kv-border-color`, `--kv-separator-width`                            |
| Radius       | `--kv-radius` (panels, menus), `--kv-radius-control` (tabs, rows, badges, bars)                                  |
| Shadow       | `--kv-shadow-raised`, `--kv-shadow-lifted`, `--kv-shadow-pressed`, `--kv-shadow-inset`, `--kv-shadow-overlay`    |
| Focus        | `--kv-focus-outline`, `--kv-disabled-opacity`                                                                    |
| Motion       | `--kv-motion-duration`, `--kv-lift-transform`, `--kv-sink-transform`, `--kv-pointer-slop`                        |
| Icons        | `--kv-icon-style`, `--kv-icon-size`                                                                              |
| Controls     | `--kv-control-button-size`, `--kv-control-button-radius`, and the button background and shadow tokens            |
| Element size | `--kv-tabstrip-height`, `--kv-omnibox-height`, `--kv-tab-width`, `--kv-sidebar-width`, `--kv-tabstrip-edge-size` |

Buttons and tabs move by `--kv-lift-transform` under the pointer and by
`--kv-sink-transform` while pressed. Both are `none` unless a recipe sets them.
`modern` stops hover and focus animations when the OS asks for reduced motion.
`neobrutalism` also removes its lift and sink.

## Frame the page

The page is drawn above the chrome, so a chrome shadow that reaches under the
page cannot show. `--kv-chrome-inset` is the gap around and between the panels
where such a shadow has room. The completion list gets room on every side but
the one that meets its input, through `--kv-completion-shadow`.

The page's corners follow `--kv-content-radius`, less the frame's border and
padding. A rounded frame gets a rounded page. A page in full screen is square.

## Swap the icons

Every icon is a token. Set the style once, then change individual pictures:

```css
:root {
  --kv-icon-style: image; /* or "glyph" for text characters */
  --kv-icon-close: url("data:image/svg+xml,…");
  --kv-icon-size: 18px;
}
```

Under `glyph`, each icon is a text character, as `tui` draws it. Under `image`,
Kvist hides the character and paints the `--kv-icon-<role>` picture as a mask
in the current text colour.

The shipped pictures are [Lucide](https://lucide.dev) icons under the ISC
licence. Each role is named after the control it belongs to. See
[Icon roles](../reference/theme-tokens.md#icon-roles) for the full list. The
window's own close button uses `window-close`; the tab close button uses
`close`.

## Show window buttons

`--kv-window-controls-display: flex` puts the window's buttons at the outer end
of the tab strip. On macOS these are the native traffic lights, in a gap
`--kv-window-controls-native-width` wide. On Linux and Windows Kvist draws the
minimize, maximize, and close buttons.

The default is `none`. `modern` and `neobrutalism` set `flex`; `tui` leaves the
buttons out. With the tab strip hidden there are no buttons, because they live
in the strip.

Style the drawn buttons with `--kv-window-controls-hover-bg`,
`--kv-window-controls-close-hover-bg`, and `--kv-window-controls-close-hover-fg`.

## New tab page

Every recipe uses the same layout for `kvist://newtab`. The active recipe
and colorscheme style the search field and the Kvist logo beside it. In narrow
windows, the logo moves above the search field. In short windows, it disappears.

Set `--kv-newtab-logo` and `--kv-newtab-ink` for the two colours of the logo
and its outlines. The logo brightens when you focus search. Set
`--kv-newtab-bg` for the background. Reload the tab to see your changes.

- **Clock.** Set `[newtab] timezone` to an IANA name or `UTC±n`. Without it,
  the clock follows your system timezone.
- **Quick links.** Set `[[newtab.links]]` to replace the default tiles.
- **Search.** The field uses your `search` template, as the URL bar does.
  Set `--kv-newtab-focus-outline` to change the focus ring.
- **Resume browsing.** Page titles share the search text colour
  (`--kv-newtab-query-fg`). Site names share the quick-link colour
  (`--kv-newtab-tile-fg`).

The old TUI dashboard and its scratchpad no longer appear. You can remove
any `--kv-newtab-style` setting from your CSS; it no longer has an effect.

Each quick-link tile has its own hue, taken from the link's name.
Four tile colours follow that hue: `--kv-newtab-tile-hover-bg`,
`--kv-newtab-tile-mark-bg`, `--kv-newtab-tile-mark-hover-bg`, and
`--kv-newtab-tile-mark-fg`.

- Set the colour itself to give every tile that exact colour.
- Set its `-base` token instead to keep a hue per tile. The tile keeps the
  colour's lightness, chroma, and alpha, and uses its own hue.

A recipe can set a tile colour itself. Then its `-base` token has no effect
until you set the colour back to `initial`. `neobrutalism` sets
`--kv-newtab-tile-hover-bg` and `--kv-newtab-tile-mark-fg` this way.

```css
:root {
  /* Every tile's letter in the same red. */
  --kv-newtab-tile-mark-fg: oklch(60% 0.2 25);
  /* Brighter tiles, each in its own hue. */
  --kv-newtab-tile-mark-bg-base: oklch(85% 0.12 0);
}
```

## Renamed tokens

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

`--kv-panel-border`, `--kv-menu-border`, and `--kv-completion-border` are whole
borders (`2px solid …`) now. Set only the colour with
`--kv-panel-border-color`, `--kv-menu-border-color`, or
`--kv-completion-border-color`.
