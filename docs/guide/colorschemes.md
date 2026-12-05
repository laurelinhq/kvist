---
title: "Colorschemes"
description: "Palettes in light and dark, independent of the recipe."
order: 8
---

A colorscheme is the palette alone: what colour things are, in a light and a
dark variant. It is separate from the recipe, so any colorscheme works with
any recipe. Pick one with `colorscheme = "<name>"` in `config.toml`, or switch
live with `:colorscheme <name>`. Without one, the recipe's own pick applies.
Three are built in:

- `rose-pine`: [Rosé Pine](https://rosepinetheme.com/) when dark, Rosé Pine
  Dawn when light. The `tui` recipe's pick.
- `violet`: soft greys with a violet accent. The `modern` recipe's pick.
- `riso`: bright print inks, yellow, pink and blue, with near-black ink
  edges. The `neobrutalism` recipe's pick.

`appearance` picks light or dark for any colorscheme: `"dark"`, `"light"`, or
`"system"` to follow your OS. Set it in `config.toml` or with
`:appearance <value>`.

A user colorscheme is one file, `~/.config/kvist/colorschemes/<name>.css`. It
goes in `@layer kvist.colorscheme` and sets every `--kv-color-*` role, each as
`light-dark(<light>, <dark>)`. Copy a built-in one from
[`src/main/colorschemes/`](../../src/main/colorschemes/) to start. A user
colorscheme with the same name as a built-in one replaces it, and editing the
one in use restyles live.

Some recipes read a role in their own way. `neobrutalism` draws its borders
and hard shadows in `--kv-color-border` and `--kv-color-shadow`, which `riso`
makes near-black. With a softer colorscheme those edges go soft too. To tune
one pair, set the roles in `config.css`:

```css
:root {
  --kv-color-border: light-dark(#111111, #0e0f14);
  --kv-color-shadow: light-dark(#111111, #0e0f14);
}
```
