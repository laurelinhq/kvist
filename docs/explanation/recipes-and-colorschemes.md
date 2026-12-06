---
title: "Recipes and colorschemes"
description: "Why the look and the palette are separate, and how they resolve."
order: 5
---

A recipe is a shape and a style. A colorscheme is a palette. Kvist keeps them
apart so any palette works with any recipe.

## What each one owns

| Concern                   | Recipe | Colorscheme |
| ------------------------- | ------ | ----------- |
| Type, density, edges      | yes    | no          |
| Layout and input defaults | yes    | no          |
| Light and dark palette    | no     | yes         |
| `color-scheme`            | no     | yes         |

A recipe sets metrics and parts in `@layer kvist.recipe`. It may also name a
default colorscheme and appearance, plus defaults for input and layout.

A colorscheme sets every `--kv-color-*` role in
`@layer kvist.colorscheme`, in both schemes. `appearance` becomes
`color-scheme` there, so one colorscheme serves light and dark.

A shipped recipe is tested for two rules: no `--kv-color-*` and no
`color-scheme`. A recipe that broke them would look wrong under the next
palette you tried.

## How a value resolves

Colours resolve from the most specific source:

1. `colorscheme` in `config.toml`.
2. The recipe's `colorscheme`.
3. No colorscheme.

A name Kvist cannot find falls back to the recipe's, then to `rose-pine`. When
neither file names one, Kvist selects no colorscheme and loads no colorscheme
CSS. The token defaults still use Rosé Pine colours, and the colorscheme layer
may still hold an `appearance` declaration.

Appearance resolves the same way:

1. `appearance` in `config.toml`.
2. The recipe's `appearance`.
3. The `color-scheme` the CSS declares.

Input and layout defaults resolve from the recipe, then the built-in defaults.
`config.toml` outranks both.

A user file replaces a built-in with the same name. Your `config.toml` and
`config.css` outrank the recipe either way, so switching recipes never loses
your own settings.

## The built-in pairings

| Recipe         | Input      | Tabs and URL bar | Palette     | Appearance | New tab   | Icons |
| -------------- | ---------- | ---------------- | ----------- | ---------- | --------- | ----- |
| `tui`          | `vim`      | top, top         | `rose-pine` | `dark`     | dashboard | glyph |
| `modern`       | `standard` | top, top         | `violet`    | `system`   | start     | image |
| `neobrutalism` | `standard` | top, bottom      | `riso`      | `system`   | start     | image |

The pairings are defaults, not requirements. Set `colorscheme` to any palette,
and `modern` stops using `violet`. Set `appearance` to pin light or dark, and
the OS setting stops applying.

## Why the split exists

The first versions of Kvist had one theme file. It set both the shape and the
colours. That made a new palette a fork of a whole theme, and a new shape a fork
of a palette.

The split fixes both:

- A colorscheme is fifteen roles, not a whole stylesheet.
- A recipe is metrics and parts, not a palette.
- A user can change one without touching the other.
- The setup wizard can offer them as separate questions.

The layers make the split enforceable. A recipe in the recipe layer cannot
outrank a colorscheme in the colorscheme layer on palette roles, and the token
tests check that each file stays in its lane.

## What the user changes

The setup wizard and the settings page treat recipe, colorscheme, and
appearance as three separate choices, but they write differently.

- A first-run wizard writes only the choices that differ from the recipe, so the
  recipe can supply the rest.
- The settings page changes only the fields you edit. An explicit value already
  in `config.toml` stays, even when it matches the current recipe. For example,
  `tui` with `colorscheme = "rose-pine"` keeps that line through a settings
  save. A later recipe switch keeps that palette, because the explicit line
  outranks the recipe.
- Changing the recipe in the settings page or a reopened wizard recalculates
  colorscheme, appearance, and the URL bar and tab regions. That can remove an
  override that matches the new recipe.

See [Write a recipe](../how-to/write-a-recipe.md) and
[Write a colorscheme](../how-to/write-a-colorscheme.md).
