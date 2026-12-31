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

`kvist://newtab` has one layout. Tokens decide how it is drawn, so a recipe
or your `config.css` can restyle it. Reload the tab to see a change.

### Change the clock

`--kv-newtab-art` picks how the clock is drawn:

| Value   | Look                                              | Default in     |
| ------- | ------------------------------------------------- | -------------- |
| `glass` | Glossy glass with a glow.                         | `modern`       |
| `glyph` | Text characters.                                  | `tui`          |
| `print` | A thick outline, a hard shadow and halftone dots. | `neobrutalism` |
| `none`  | Plain text above the search field.                |                |

Any style works with any recipe and colorscheme:

```css
:root {
  --kv-newtab-art: print;
  --kv-newtab-art-1: hotpink;
  --kv-newtab-clock-weight: 400;
}
```

- **Colours.** `--kv-newtab-art-1` to `--kv-newtab-art-4` colour the clock and
  the link marks. They follow the colorscheme's accent, danger, second accent
  and warning colours. `--kv-newtab-art-ink` is the outline and shadow of
  `print`.
- **Thickness.** `--kv-newtab-clock-weight` takes a number from 100 to 900.
- **Glow.** `--kv-newtab-glow` lights the `glass` clock and the search field.
  Its opacity sets the strength.
- **Text size.** `--kv-newtab-clock-size` sizes the plain text clock.
- **Place.** The clock fills the `.kv-art` box. Move or resize that box to move
  the clock.
- **Time zone.** Set `[newtab] timezone` to an IANA name or `UTC±n`. Without
  it, the clock follows your system.

The Kvist logo melts into the clock in the first new tab of each day. It comes
back while you use the search field. If your system asks for reduced motion,
the clock and logo change without moving. Kvist also shows plain text in small
windows, and on computers without graphics acceleration.

### Change the links and search field

- **Links.** Set `[[newtab.links]]` to replace the default links. Set
  `--kv-newtab-links` to `tiles` or `rows` to change how they are laid out.
- **Link marks.** Each mark takes the next of the four art colours. Set
  `--kv-newtab-tile-mark-fg` to give every mark the same text colour. In the
  `tiles` layout, `--kv-newtab-tile-mark-bg` gives them the same background.
  The `rows` layout, the default unless a recipe sets `tiles`, draws no background.
- **Greeting.** Use `--kv-newtab-greeting-size` and `--kv-newtab-greeting-fg`.
  `--kv-newtab-date-fg` colours the date.
- **Search.** The field uses your `search` template, as the URL bar does. Set
  `--kv-newtab-focus-outline` to change the focus ring.

### Removed new tab tokens

These no longer have an effect, so you can remove them from your CSS:

- `--kv-newtab-style`, `--kv-newtab-glow-alt`, `--kv-newtab-logo` and
  `--kv-newtab-ink`.
- The `-base` tile tokens, such as `--kv-newtab-tile-mark-bg-base`. Marks take
  their colours from the art instead of the link's name.
- `--kv-newtab-tile-hover-fg` and the `--kv-newtab-tile-mark-*` hover, active
  and shadow tokens.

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
