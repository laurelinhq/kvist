---
title: "How configuration loads"
description: "The layers a setting passes through, and what happens when one is wrong."
order: 3
---

Each setting has a default. A recipe may change it. `config.toml` may change it
again. Some values can also be previewed before they are saved. This page
explains the order and why it is that order.

## The layers

From lowest to highest:

1. **Built-in defaults.** `DEFAULT_SETTINGS` and the token defaults in
   `tokens.css`.
2. **The recipe.** Its TOML sets defaults for colours, input, and layout. Its
   CSS sets metrics and parts in `@layer kvist.recipe`.
3. **`config.toml`.** Your settings. They outrank the recipe.
4. **The colorscheme.** It sets every palette role in
   `@layer kvist.colorscheme`. `appearance` becomes `color-scheme` there.
5. **`config.css`.** Your CSS is unlayered, so it outranks every layer.
6. **A preview.** The setup wizard or the settings page can hold a config that
   outranks the files until the preview ends.

Layers 1–3 decide a setting's value. Layers 4–5 paint it. A preview is
temporary state, not a file.

## Why a recipe only sets defaults

A recipe that set the colours directly would break the next colorscheme you
tried. So recipes cannot set `--kv-color-*` or `color-scheme`. The palette is a
separate concern with a separate layer.

The same idea runs through the setup wizard. Its saved `config.toml` contains
only the choices that differ from the chosen recipe. Anything it wrote would
outrank the recipe forever, and a later `:recipe` could not change it.

## Why `config.toml` keeps the last good parse

The file is hand-edited and reloaded while you type a save. Half a file is a
normal state. So:

- A value with the wrong type falls back to the recipe's value or the built-in
  value, and the problem is reported.
- An unknown value falls back to the documented fallback, and the problem is
  reported.
- A file that does not parse keeps the last config that parsed. Your layout
  does not vanish because a quote is missing.

Problems appear in the status row, with the file, the field, and the reason.
Unknown top-level keys are ignored. Every other problem is reported.

## Why applying takes a moment

The parts of a config do not reach the app at the same time. The ad blocker may
fetch filter lists, local pages reload their CSS, and downloads read their
directory. Kvist applies a config one step at a time, in order.

`current` is published only after every process-wide consumer has taken the new
config. A window opened in the middle of an apply never configures itself from a
config the rest of the app has not seen.

## How a preview ends

A preview belongs to its owner: `setup` or `settings`. It outranks the loaded
files until that owner ends it.

A preview that was never saved ends at once. A preview that was saved ends on
the next file load, not at the moment of the write. Ending it at once would show
the old look for the watcher's debounce and then flash the new one.

Each preview carries a revision number. A slow preview that lands after a newer
one is dropped, so the newest edit always wins.

## Why each file is watched

Kvist watches `config.toml`, `config.css`, the recipes, colorschemes, keymaps,
and user styles. Saves are debounced, so an editor that writes a file in several
steps causes one reload rather than several.

The watcher also creates the directories itself: `recipes/`, `colorschemes/`,
and `keymaps/`. A missing directory is not an error, and neither is an empty one.

## What is not a layer

- `kvist://settings` is not a file. It is a page that edits the files.
- The database is not config. Bookmarks, history, session, and zoom are data,
  not settings, and they are changed through Msgs and commands.
- The command line is not a layer. `:recipe` writes one line in `config.toml`,
  and the reload applies it like any other save.
