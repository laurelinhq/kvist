---
title: "Kvist documentation"
description: "What Kvist is, and how this documentation is organized."
order: 1
---

Kvist is a hackable, TUI-styled, vim-modal browser. Electron and Chromium run
the pages. Svelte 5 draws the chrome. You change how the browser looks and
behaves by editing plain-text files.

Kvist borrows its look from [textfox](https://github.com/adriankarlen/textfox)
and its keyboard model from [Vimium](https://vimium.github.io/).

> [!IMPORTANT]
> Kvist is early and incomplete. It is a personal hobby project. Expect
> missing features, rough edges, and breaking changes to the config format and
> to keybindings.

## How to use this documentation

The documentation has four parts. Each part answers a different kind of
question. Choose the part that matches what you need now.

| Part                                        | Use it when                                        |
| ------------------------------------------- | -------------------------------------------------- |
| [Tutorials](tutorials/get-started.md)       | You are new and want to learn by doing.            |
| [How-to guides](how-to/configure-layout.md) | You have a goal and want the steps to reach it.    |
| [Reference](reference/config-toml.md)       | You need an exact key, default, token, or command. |
| [Explanation](explanation/architecture.md)  | You want to understand why Kvist works this way.   |

Start with [Get started](tutorials/get-started.md) if this is your first
install. Otherwise, go to the page that matches your task.

## Tutorials

- [Get started](tutorials/get-started.md): install Kvist, finish the setup
  wizard, and use the first keys.

## How-to guides

- [Configure the layout](how-to/configure-layout.md)
- [Theme the chrome](how-to/theme-the-chrome.md)
- [Navigate and search](how-to/navigate-and-search.md)
- [Rebind keys](how-to/rebind-keys.md)
- [Edit settings](how-to/edit-settings.md)
- [Write a recipe](how-to/write-a-recipe.md)
- [Write a colorscheme](how-to/write-a-colorscheme.md)
- [Add user styles](how-to/add-user-styles.md)
- [Manage downloads](how-to/manage-downloads.md)
- [Manage bookmarks](how-to/manage-bookmarks.md)
- [Block ads and trackers](how-to/block-ads.md)
- [Cut a release](how-to/release.md)

## Reference

- [`config.toml`](reference/config-toml.md)
- [Keybindings](reference/keybindings.md)
- [Commands](reference/commands.md)
- [Theme tokens](reference/theme-tokens.md)
- [File locations](reference/file-locations.md)
- [Scripts](reference/scripts.md)

## Explanation

- [Architecture](explanation/architecture.md)
- [Why Electron](explanation/why-electron.md)
- [How configuration loads](explanation/configuration-model.md)
- [Input modes](explanation/input-modes.md)
- [Recipes and colorschemes](explanation/recipes-and-colorschemes.md)
- [Ad blocking](explanation/ad-blocking.md)
