---
title: "Write a recipe"
description: "Make a look of your own from CSS tokens and a small TOML file."
order: 6
---

A recipe is a starting point. It sets a shape and style, plus defaults for
colours, input, and layout. Pick one with `recipe = "<name>"` in `config.toml`,
or switch live with `:recipe <name>`.

Three recipes are built in: `modern`, `neobrutalism`, and `tui`. A
`config.toml` with no `recipe` line gets `modern`, and so does an unknown name.

## Make your own

A recipe is a pair of files in `~/.config/kvist/recipes/`, or
`$XDG_CONFIG_HOME/kvist/recipes/` when that variable is set:

- `<name>.css`, required. The style.
- `<name>.toml`, optional. The defaults.

A user recipe with the same name as a built-in one replaces it. The `.css`
file also decides whether the recipe is listed: a `.toml` alone is reported
and not applied.

Names use lowercase letters, digits, and `-`.

## Write the CSS

The CSS goes in `@layer kvist.recipe`. Set tokens only. Leave the palette and
`color-scheme` to a colorscheme, so the recipe works with any of them.

```css
@layer kvist.recipe {
  :root {
    --kv-font-family: "Iosevka", monospace;
    --kv-font-size: 13px;
    --kv-radius: 0;
    --kv-radius-control: 0;
    --kv-border-width: 1px;
    --kv-panel-label-display: block;
    --kv-tab-active-bg: var(--kv-color-bg-selected);
    --kv-icon-style: glyph;
    --kv-newtab-style: dashboard;
  }
}
```

A recipe must not set `--kv-color-*` or `color-scheme`. A shipped recipe is
tested for it, and the rule keeps the recipe usable with every colorscheme. To
tune a colour, write `config.css` or a colorscheme.

See [Theme tokens](../reference/theme-tokens.md) for the tokens a recipe can
set.

## Write the TOML

The TOML sets defaults for `colorscheme`, `appearance`, `[input]`, and
`[layout]`. It may also carry `name` and `description` for the setup wizard and
the settings page.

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

`format` must be `1`. A file with no `format`, or with another value, is
skipped; its CSS still applies.

A recipe cannot set anything else. A key outside the list above is reported as
"not settable by a recipe".

`[input] mode` names a key preset. A recipe often names its own engine:
`modern` and `neobrutalism` use `standard`, `tui` uses `vim`.

`[layout.<element>]` accepts the same fields as `config.toml`, so a recipe can
start with tabs on top or the URL bar at the bottom.

Density and search are not the recipe's to set. They belong to the user and the
setup wizard.

## Check it

Save the files. Editing the recipe in use restyles the chrome live. An open
`kvist://newtab` keeps its old stylesheet until you reload it. If the TOML has a
problem, Kvist reports it and keeps the recipe's CSS. Your `config.toml` and
`config.css` sit on top of the recipe, so switching recipes never loses what
you set yourself.

## See also

- [Recipes and colorschemes](../explanation/recipes-and-colorschemes.md): how
  the two combine, and why they are separate.
- [Write a colorscheme](write-a-colorscheme.md).
