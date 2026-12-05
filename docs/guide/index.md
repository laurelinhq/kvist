---
title: "Introduction"
description: "What Kvist is, who it is for, and what it can do."
order: 1
---

Kvist is a hackable, TUI-styled, vim-modal browser: Electron and Chromium
underneath, Svelte 5 chrome on top, retheme it from a plain-text config file.

It borrows two things from other projects: the
[textfox](https://github.com/adriankarlen/textfox) look (minimal, no chrome
chrome, theme from a config file) and a [Vimium](https://vimium.github.io/)-style
interaction model (normal, insert, and command modes, keyboard-first
navigation).

> **Status:** early and incomplete. This is a personal hobby project. Expect
> missing features, rough edges, and breaking changes to config format and
> keybindings.

## Why Electron

I wanted to build a hackable browser with a Chromium core. Electron is a
perfect tool for that: a real, fully compatible rendering engine, and a
chrome (window, tabs, omnibox) that's just TypeScript and Svelte, with Vite's
hot reload making it fast to iterate on.

It also keeps Chromium itself out of my hands. If I'd forked Chromium
directly, I'd be stuck patching and rebuilding it myself just to get a custom
chrome. Electron already does that work and hands me a clean API to build the
UI on instead, which is exactly what I wanted. Building my own version of
Electron would be pointless: I have no reason to believe I'd do a better job
than the people already maintaining it.

## Who this is for

People who want a browser they can reshape: rebind keys, rewrite the theme,
change how tabs behave, all from plain-text config instead of a settings UI.
It's not aimed at being the fastest or leanest browser around, which is also
why it's not a Rust project. Chromium's heavy resource usage is,
unfortunately, a necessary part of a project with this vision.

## Features

- **Vim modal editing** for the browser chrome. Normal mode drives
  navigation and tabs, insert mode hands the keyboard to a text field or the
  omnibox, command mode runs `:` commands. See [Keybindings](keybindings.md).
- **Config-file driven, not a settings UI.** `~/.config/kvist/config.toml`
  for behavior, `~/.config/kvist/config.css` for the entire look. See
  [Configuration](configuration.md).
- **Unlayered user CSS.** Your `config.css` always outranks what Kvist
  ships, with no specificity fights and no `!important`.
- **Vertical or horizontal tabs**, configurable via `config.toml`.
- **Ad and tracker blocking** built in, using EasyList and uBlock Origin's
  own filter lists. See [Ad blocking](ad-blocking.md).
- **Per-site user styles**, in the spirit of Stylus: drop UserCSS-format
  `.css` files into `~/.config/kvist/styles/`, live-reloaded on save, and
  open every file that applies to the current page with `:style`. See
  [User styles](user-styles.md).
- Single `WebContentsView` per tab, hidden rather than destroyed on switch.

## Roadmap

Roughly what's next, in no particular order and with no promised timeline:

- In-page navigation, the start of in-page vim.
- Per-site blocking toggles, and user filter lists.
- Bookmarks.
- A toggleable UI, so the omnibox, tab bar, and other chrome pieces can be
  hidden on demand.
- A custom sidebar.
- Default new tab page.

Extensions (a real distribution model, Bitwarden and other extension
integrations) are deliberately not on this list. They need dedicated design
thought this project isn't giving them yet, so that work is parked rather
than queued.

## A note on AI

I use AI tools as an assistant while building Kvist, and some of the code in
this repository was generated with their help. This isn't a vibe-coded
project: I review, understand, and take responsibility for everything that
gets merged. AI is a tool in the process, not the author of it.
