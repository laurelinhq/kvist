---
title: "Write a colorscheme"
description: "Make a palette in light and dark, independent of the recipe."
order: 7
---

A colorscheme is the palette alone: what colour things are, in a light and a
dark variant. It is separate from the recipe, so any colorscheme works with any
recipe.

Pick one with `colorscheme = "<name>"` in `config.toml`, or switch live with
`:colorscheme <name>`.

Three are built in:

| Name        | Look                                                                                            |
| ----------- | ----------------------------------------------------------------------------------------------- |
| `rose-pine` | [Rosé Pine](https://rosepinetheme.com/) when dark, Rosé Pine Dawn when light. Kvist's fallback. |
| `violet`    | Soft greys with a violet accent.                                                                |
| `riso`      | Bright print inks: yellow, pink, and blue, with near-black ink edges.                           |

Without a `colorscheme` line, the recipe's pick applies. A name Kvist cannot
find falls back to the recipe's pick, then to `rose-pine`. When neither you nor
the recipe names one, no colorscheme loads and the tokens keep their Rosé Pine
defaults. `rose-pine` is the fallback, not an always-selected default.

## Pick light or dark

`appearance` chooses the scheme:

```toml
appearance = "dark" # "dark", "light", or "system"
```

Set it in `config.toml`, with `:appearance <value>`, or on the settings page.
`system` follows your OS. Every colorscheme carries both variants.

`appearance` changes Kvist's chrome only. Websites keep following your OS
setting. You can also set `color-scheme` in `config.css`, which wins over
`appearance`.

## Make your own

A user colorscheme is one file,
`~/.config/kvist/colorschemes/<name>.css`, or
`$XDG_CONFIG_HOME/kvist/colorschemes/<name>.css` when that variable is set. It
goes in
`@layer kvist.colorscheme` and sets every `--kv-color-*` role, each as
`light-dark(<light>, <dark>)`.

```css
@layer kvist.colorscheme {
  :root {
    --kv-color-bg: light-dark(#faf4ed, #191724);
    --kv-color-bg-raised: light-dark(#fffaf3, #1f1d2e);
    --kv-color-bg-selected: light-dark(#f2e9e1, #26233a);
    --kv-color-bg-track: light-dark(#dfdad9, #403d52);

    --kv-color-fg: light-dark(#575279, #e0def4);
    --kv-color-fg-dim: light-dark(#797593, #908caa);
    --kv-color-fg-faint: light-dark(#9893a5, #6e6a86);

    --kv-color-accent: light-dark(#907aa9, #c4a7e7);
    --kv-color-accent-alt: light-dark(#56949f, #9ccfd8);
    --kv-color-warning: light-dark(#ea9d34, #f6c177);
    --kv-color-danger: light-dark(#b4637a, #eb6f92);

    --kv-color-border: light-dark(#cecacd, #26233a);
    --kv-color-on-accent: #191724;
    --kv-color-on-selected: light-dark(#575279, #e0def4);
    --kv-color-shadow: light-dark(rgb(87 82 121 / 25%), rgb(0 0 0 / 50%));
    --kv-color-glint: light-dark(rgb(255 255 255 / 80%), rgb(255 255 255 / 6%));
  }
}
```

Copy the role list above to start. It covers every role, in both schemes.

A user colorscheme with the same name as a built-in one replaces it. Editing
the one in use restyles the chrome live. An open `kvist://newtab` keeps its
old stylesheet until you reload it.

## Every role

| Role                     | Used for                                         |
| ------------------------ | ------------------------------------------------ |
| `--kv-color-bg`          | The chrome background and the page frame.        |
| `--kv-color-bg-raised`   | Panels and rows above the base.                  |
| `--kv-color-bg-selected` | A selected tab or row.                           |
| `--kv-color-bg-track`    | A track behind a bar.                            |
| `--kv-color-fg`          | Body text.                                       |
| `--kv-color-fg-dim`      | Secondary text and labels.                       |
| `--kv-color-fg-faint`    | Placeholders and quiet metadata.                 |
| `--kv-color-accent`      | The main highlight.                              |
| `--kv-color-accent-alt`  | A second highlight, for success and insert mode. |
| `--kv-color-warning`     | Warnings, command mode, and find mode.           |
| `--kv-color-danger`      | Errors, close buttons, and failed downloads.     |
| `--kv-color-border`      | Borders and separators.                          |
| `--kv-color-on-accent`   | Text drawn on an accent fill.                    |
| `--kv-color-on-selected` | Text and icons on a selected fill.               |
| `--kv-color-shadow`      | Shadows.                                         |
| `--kv-color-glint`       | The lit edge of a soft shadow.                   |

## Tune one role

A bright selected fill needs its own ink. `riso` paints `--kv-color-bg-selected`
in fluorescent pink and sets `--kv-color-on-selected` to near-black. A scheme
that leaves the role out keeps the colour each place drew with before the role
existed, so an older file still reads. Set the role when your selected fill is
a bright ink:

```css
:root {
  --kv-color-on-selected: light-dark(#111111, #111111);
}
```

Some recipes read a role in their own way. `neobrutalism` draws its borders and
hard shadows in `--kv-color-border` and `--kv-color-shadow`, which `riso` makes
near-black. With a softer colorscheme those edges go soft too.

To tune one pair without writing a whole colorscheme, set the roles in
`config.css`:

```css
:root {
  --kv-color-border: light-dark(#111111, #0e0f14);
  --kv-color-shadow: light-dark(#111111, #0e0f14);
}
```

Your unlayered rule beats the colorscheme layer.

## See also

- [Recipes and colorschemes](../explanation/recipes-and-colorschemes.md).
- [Theme tokens](../reference/theme-tokens.md): every token, including the
  palette.
