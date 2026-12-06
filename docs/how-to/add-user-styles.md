---
title: "Add user styles"
description: "Per-site CSS for web pages, live-reloaded from ~/.config/kvist/styles/."
order: 8
---

`config.css` themes the chrome. `~/.config/kvist/styles/` themes web pages, in
the style of Stylus. With `XDG_CONFIG_HOME` set, the directory is
`$XDG_CONFIG_HOME/kvist/styles/` instead.

Drop any `.css` file into that directory. Kvist picks it up on save; there is
no restart.

## Scope a style to sites

A file can start with a UserCSS metadata comment. With a metadata block
present, each `@-moz-document` block applies only where it matches:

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

Kvist supports `domain()`, `url()`, `url-prefix()`, and `regexp()`.

What applies where:

- With a metadata block, a block scoped by `@-moz-document` applies only on a
  match.
- CSS between blocks, or above the metadata comment, applies everywhere.
- With no metadata block, the whole file is plain CSS and applies everywhere.
  A stray `@-moz-document` does not scope it.

Multiple files, and multiple blocks in one file, all combine.

## What the metadata holds

Kvist reads these metadata fields to name the style in messages: `name`,
`namespace`, `version`, `description`, `author`, `license`, and
`homepageURL`. Other metadata keys are skipped in silence, including `@var`.

Scoping comes from the `@-moz-document` blocks, not from the metadata fields.

## No preprocessing

Kvist injects plain CSS only. There is no LESS or Stylus preprocessing, on
purpose: the file works because it is CSS, with no build step between the file
and the page.

A file that declares `@preprocessor less`, `stylus`, or `uso` is skipped rather
than injected uncompiled, and Kvist logs a message. An unknown
`@preprocessor` value is reported as a problem. A skipped file's matchers are
still read, so `:style` can still open it for editing.

Theme repositories that ship `.user.less` files need converting to plain CSS
first. There is no bundled conversion tool.

## Open the files for a page

```text
:style
```

Kvist opens every style file whose rules apply to the current page, using
whatever your OS opens `.css` files with. That includes a skipped file whose
matchers still apply, because that is the file you would want to fix.

## Cascade

User styles are injected at author origin, beside the page's own sheets. A site
can win a rule against them, and a site's `!important` does too. The ad
blocker's hiding rules are different: they use user origin, so they beat the
page.

## See also

- [File locations](../reference/file-locations.md): where the styles directory
  sits.
- [Theme the chrome](theme-the-chrome.md): styling Kvist itself.
