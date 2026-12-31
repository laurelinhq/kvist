---
title: "Theme tokens"
description: "The three token tiers, the palette roles, and the metrics."
order: 4
---

Kvist's theme is three tiers of CSS custom properties. Every token has a
built-in default. A colorscheme sets the palette. A recipe and your
`config.css` set metrics and parts.

## Tiers

| Tier    | Prefix             | Set by                            | Purpose                              |
| ------- | ------------------ | --------------------------------- | ------------------------------------ |
| Palette | `--kv-color-*`     | A colorscheme.                    | What colour things are.              |
| Metrics | `--kv-*` (no part) | A recipe or `config.css`.         | Type, density, space, edges, motion. |
| Parts   | `--kv-<part>-*`    | A recipe or `config.css`, rarely. | One component's values.              |

Components read part tokens only. A part token is built from the palette and
metrics, so changing a palette or a metric moves every part that uses it.

The layers, lowest first:

```css
@layer kvist.reset, kvist.tokens, kvist.recipe, kvist.colorscheme, kvist.components;
```

`kvist.tokens` holds the defaults. `kvist.recipe` and `kvist.colorscheme` hold
what a recipe and a colorscheme set. `kvist.components` holds the rules that use
them. Your `config.css` is unlayered, so it beats all four.

## Palette roles

Every `--kv-color-*` role is a `light-dark(<light>, <dark>)` pair.

| Role                     | Meaning                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `--kv-color-bg`          | The chrome background and the page frame.                                                                     |
| `--kv-color-bg-raised`   | Panels and rows above the base.                                                                               |
| `--kv-color-bg-selected` | A selected tab or row.                                                                                        |
| `--kv-color-bg-track`    | A track behind a progress bar.                                                                                |
| `--kv-color-fg`          | Body text.                                                                                                    |
| `--kv-color-fg-dim`      | Secondary text and panel labels.                                                                              |
| `--kv-color-fg-faint`    | Placeholders and quiet metadata.                                                                              |
| `--kv-color-accent`      | The main highlight, and normal mode's badge.                                                                  |
| `--kv-color-accent-alt`  | A second highlight, including insert mode.                                                                    |
| `--kv-color-warning`     | Warnings, command mode, and find mode.                                                                        |
| `--kv-color-danger`      | Errors, close buttons, and failed downloads.                                                                  |
| `--kv-color-border`      | Borders and separators.                                                                                       |
| `--kv-color-on-accent`   | Text drawn on an accent fill.                                                                                 |
| `--kv-color-on-selected` | Text on a selected fill. While a scheme leaves it out, each consumer keeps the colour it had before the role. |
| `--kv-color-shadow`      | Shadows.                                                                                                      |
| `--kv-color-glint`       | The lit side of a soft, two-sided shadow.                                                                     |

A colorscheme must set every role, in both schemes. A recipe must set none.

## Metrics

| Family         | Tokens                                                                                                                                                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Font           | `--kv-font-family`, `--kv-font-size`, `--kv-font-weight`, `--kv-font-weight-strong`                                                                                                                                                                          |
| Density        | `--kv-density`, `--kv-control-height`                                                                                                                                                                                                                        |
| Space          | `--kv-space`, `--kv-space-sm`, `--kv-gap`, `--kv-chrome-inset`                                                                                                                                                                                               |
| Border         | `--kv-border-width`, `--kv-border-style`, `--kv-border-color`, `--kv-separator-width`                                                                                                                                                                        |
| Radius         | `--kv-radius`, `--kv-radius-control`                                                                                                                                                                                                                         |
| Shadow         | `--kv-shadow-raised`, `--kv-shadow-lifted`, `--kv-shadow-pressed`, `--kv-shadow-inset`, `--kv-shadow-overlay`                                                                                                                                                |
| Transform      | `--kv-lift-transform`, `--kv-sink-transform`, `--kv-pointer-slop`                                                                                                                                                                                            |
| Focus          | `--kv-focus-outline`, `--kv-disabled-opacity`                                                                                                                                                                                                                |
| Motion         | `--kv-motion-duration`                                                                                                                                                                                                                                       |
| Icons          | `--kv-icon-style`, `--kv-icon-size`                                                                                                                                                                                                                          |
| Control button | `--kv-control-button-size`, `--kv-control-button-radius`, `--kv-control-button-hover-bg`, `--kv-control-button-padding`, `--kv-control-button-border`, `--kv-control-button-shadow`, `--kv-control-button-hover-shadow`, `--kv-control-button-active-shadow` |
| Element size   | `--kv-tabstrip-height`, `--kv-sidebar-width`, `--kv-omnibox-height`, `--kv-tab-width`, `--kv-tabstrip-edge-size`                                                                                                                                             |

## Parts

Part tokens follow the element they style. Each group is declared together in
`tokens.css`, next to the component that reads it.

| Group            | Prefix                            | Covers                                                                                                 |
| ---------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Chrome and frame | `--kv-chrome-*`, `--kv-content-*` | The window background and the page's frame.                                                            |
| Scrollbars       | `--kv-scrollbar-*`                | Size, track, and thumb of scrollbars in Kvist's own views and pages.                                   |
| Panels           | `--kv-panel-*`                    | The framed box every region is built from, including its border label.                                 |
| Tab strip        | `--kv-tabstrip-*`                 | The strip box, its padding, gap, and edge.                                                             |
| Tabs             | `--kv-tab-*`                      | Tab states, close button, loading animation.                                                           |
| Window buttons   | `--kv-window-controls-*`          | The native gap and the drawn buttons.                                                                  |
| Mode badge       | `--kv-mode-*`                     | The badge for each mode.                                                                               |
| Command line     | `--kv-cmdline-*`                  | The `:` line.                                                                                          |
| Find             | `--kv-find-*`                     | The `/` line and its match count.                                                                      |
| Prompts          | `--kv-prompt-*`                   | Permission questions and their answers.                                                                |
| Messages         | `--kv-message-*`                  | The echo line and its levels.                                                                          |
| URL bar          | `--kv-omnibox-*`                  | The bar, its buttons, and its placeholder.                                                             |
| Completion       | `--kv-completion-*`               | The list, its rows, badges, and shadow.                                                                |
| Menus            | `--kv-menu-*`                     | The in-page context menu.                                                                              |
| Downloads        | `--kv-downloads-*`                | Rows, bars, and one colour per state.                                                                  |
| Bookmarks        | `--kv-bookmarks-*`                | Rows, filter, and delete button.                                                                       |
| Palette          | `--kv-palette-*`                  | The floating command palette.                                                                          |
| New tab          | `--kv-newtab-*`                   | Clock, search, links and recent pages. See [New tab page](../how-to/theme-the-chrome.md#new-tab-page). |
| Icons            | `--kv-icon-<role>`                | One picture per role, as a CSS image.                                                                  |

The tab strip marks unloaded tabs with `.kv-tab.is-dormant`. Set
`--kv-tab-dormant-opacity` (default `0.7`) to change how dim the label looks.

`--kv-omnibox-integrated-width` is the URL field's width in a tab-strip row,
`32ch` by default. `[layout.omnibox] size` overrides it. See
[Configure the layout](../how-to/configure-layout.md#put-the-url-field-in-the-tab-strip).

`--kv-tabstrip-address-*` style the site button that `[layout.omnibox]
address-in-tabs` adds to the tab strip. `--kv-tabstrip-address-width` caps
its width in a row, `24ch` by default. In a column it is as wide as the strip.
See [Configure the layout](../how-to/configure-layout.md#show-the-address-in-the-tab-strip).

The `--kv-scrollbar-*` tokens style scrollbars in the chrome, its overlays,
and Kvist's own pages, such as `kvist://settings`. Websites keep their own
scrollbars. `--kv-scrollbar-thumb-border` with a transparent colour leaves a
gap around the thumb. `--kv-scrollbar-track-margin` keeps the thumb clear of
rounded corners. To use Chromium's standard scrollbar instead, set
`scrollbar-color` or `scrollbar-width` in `config.css` to a value other than
`auto`, such as `scrollbar-width: thin`. Either one turns the token styling
off for that element.

`--kv-completion-stacked-padding-block` is the space above and below a
completion row that shows its hint on a second line. Rows do this when the
list is narrower than `48ch`.

The `--kv-icon-<role>` tokens are generated from the icons Kvist ships. See
[Theme the chrome](../how-to/theme-the-chrome.md#swap-the-icons).

## Icon roles

Each `--kv-icon-<role>` token takes a CSS image. These are the roles Kvist
uses:

| Group             | Roles                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| Window and tabs   | `new-tab`, `close`, `window-close`, `minimize`, `maximize`, `restore`                                         |
| Navigation        | `back`, `forward`, `reload`                                                                                   |
| Find and search   | `search`, `find`                                                                                              |
| Library           | `bookmark`, `bookmarked`, `bookmarks`, `downloads`, `delete`, `filter`                                        |
| Modes and lists   | `command`, `kind-tab`, `kind-bookmark`, `kind-history`, `kind-command`, `kind-alias`, `kind-default`          |
| Status            | `message`, `message-error`, `question`, `loading`, `page`, `devtools`                                         |
| Downloads         | `download-progressing`, `download-paused`, `download-completed`, `download-cancelled`, `download-interrupted` |
| Prompts and setup | `radio`, `radio-checked`                                                                                      |

The window's close button uses `window-close`. A tab's close button uses
`close`.

## Rules Kvist keeps

- Components take colours from part tokens. They never hard-code a colour,
  border, or shadow.
- Every token is declared, and the layer order is fixed.
- A recipe never sets `--kv-color-*` or `color-scheme`.
- A colorscheme sets every role, in both schemes.

`light-dark()` stays native, so a `color-scheme` in `config.css` takes effect.

## Related

- [Theme the chrome](../how-to/theme-the-chrome.md): tasks and examples.
- [Write a colorscheme](../how-to/write-a-colorscheme.md).
- [Configure the layout](../how-to/configure-layout.md): the `size` field.
