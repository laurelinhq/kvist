---
title: "User styles"
description: "Stylus-style per-site CSS, live-reloaded from ~/.config/kvist/styles/."
order: 9
---

`config.css` themes the chrome; `~/.config/kvist/styles/` themes pages
themselves, Stylus-style. With `XDG_CONFIG_HOME` set, the directory is
`$XDG_CONFIG_HOME/kvist/styles/` instead, as for the rest of the
[configuration](configuration.md). Drop any `*.css` file into that directory
and it is picked up live — no restart, same as `config.toml`.

A file may start with a UserCSS metadata comment to scope itself to specific
sites:

```css
/* ==UserStyle==
@name My GitHub tweaks
==/UserStyle== */
@-moz-document domain("github.com") {
  body {
    font-family: monospace;
  }
}
```

`domain()`, `url()`, `url-prefix()` and `regexp()` are all supported, each
`@-moz-document` block only applies where it matches, and a file with no
metadata block at all (or CSS outside any block) applies everywhere. Multiple
files, and multiple blocks within one file, all combine.

Only plain CSS is injected — there is no LESS/Stylus-lang preprocessing, on
purpose, the same reasoning as unlayered `config.css`: it works _because_
it's just CSS, with no build step between file and effect. A file that
declares `@preprocessor less`/`stylus`/`uso` is skipped with a log message
rather than injected uncompiled. Theme repos that ship `.user.less` (like
[rose-pine/userstyles](https://github.com/rose-pine/userstyles)) need
converting to plain CSS first; there is currently no bundled tool for that.

`:style` opens, for editing, every file in that directory whose rules apply
to the page you're currently on — handed to whatever your OS opens `.css`
files with.
