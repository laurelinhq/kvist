---
title: "Commands"
description: "Every command, its aliases, and its argument."
order: 3
---

Run a command from the command line: press `:` and type the name, then Enter.

```text
:tabnew https://example.com
```

Every command also runs under its dotted name. The table lists the names and
the short aliases. Aliases and dotted names both complete at the `:` prompt.

## Tabs

| Command             | Alias       | Argument    | What it does                                                                |
| ------------------- | ----------- | ----------- | --------------------------------------------------------------------------- |
| `tab.new`           | `tabnew`    | `[url]`     | Open a new tab. The homepage if no URL.                                     |
| `tab.close`         | `q`, `quit` |             | Close the active tab.                                                       |
| `tab.reopen`        | `undo`      |             | Reopen the last closed tab.                                                 |
| `tab.next`          |             |             | Go to the next tab.                                                         |
| `tab.prev`          |             |             | Go to the previous tab.                                                     |
| `tab.select`        |             | `<n\|last>` | Go to tab `n`, or the last tab.                                             |
| `tab.unload`        |             | `<n\|last>` | Unload a background tab by position, starting at 1.                         |
| `tab.unload-others` |             |             | Unload all eligible background tabs.                                        |
| `tab.keep-loaded`   |             |             | Toggle protection from freezing and unloading for this tab until it closes. |
| `session.restore`   |             |             | Reopen the tabs from the last session.                                      |

The active tab never unloads. See [Manage tab memory](../how-to/manage-tab-memory.md)
for the other protections, and for
[when Kvist offers to restore a session](../how-to/manage-tab-memory.md#bring-back-your-last-session).

## Navigation

| Command       | Alias         | Argument | What it does                  |
| ------------- | ------------- | -------- | ----------------------------- |
| `nav.back`    |               |          | Go back.                      |
| `nav.forward` |               |          | Go forward.                   |
| `nav.reload`  | `r`, `reload` |          | Reload the page.              |
| `nav.open`    | `o`, `open`   | `<url>`  | Open a URL in the active tab. |

## Scrolling

| Command            | What it does               |
| ------------------ | -------------------------- |
| `scroll.down`      | Scroll down one step.      |
| `scroll.up`        | Scroll up one step.        |
| `scroll.half-down` | Scroll half a screen down. |
| `scroll.half-up`   | Scroll half a screen up.   |
| `scroll.top`       | Scroll to the top.         |
| `scroll.bottom`    | Scroll to the bottom.      |

## Find

| Command      | What it does                  |
| ------------ | ----------------------------- |
| `find.open`  | Open the find line.           |
| `find.next`  | Go to the next match.         |
| `find.prev`  | Go to the previous match.     |
| `find.clear` | Clear the match highlighting. |

## Hints

| Command      | What it does                         |
| ------------ | ------------------------------------ |
| `hints.show` | Label every link, button, and field. |
| `hints.hide` | Give up hinting.                     |
| `hints.key`  | Type one key of a hint label.        |

`hints.key` takes its argument from the engine, so no key can be bound to it.

## Focus and modes

| Command         | What it does                          |
| --------------- | ------------------------------------- |
| `focus.page`    | Give the keyboard to the page.        |
| `focus.chrome`  | Give the keyboard to the chrome.      |
| `focus.omnibox` | Type in the URL bar.                  |
| `cmdline.open`  | Open the command line.                |
| `insert.enter`  | Hand every key to the page.           |
| `insert.leave`  | Take the keyboard back from the page. |

## Downloads

| Command            | Alias       | Argument | What it does                               |
| ------------------ | ----------- | -------- | ------------------------------------------ |
| `downloads.toggle` | `downloads` |          | Keep the panel open, or let it go.         |
| `downloads.clear`  |             |          | Forget the downloads that stopped.         |
| `downloads.cancel` |             | `[n]`    | Stop row `n`, or the newest live transfer. |

## Prompts

| Command        | What it does                   |
| -------------- | ------------------------------ |
| `prompt.allow` | Allow what the page asked for. |
| `prompt.deny`  | Deny what the page asked for.  |

## Clipboard

| Command                | What it does                      |
| ---------------------- | --------------------------------- |
| `clipboard.yank`       | Copy the page URL.                |
| `clipboard.open`       | Open the copied URL.              |
| `clipboard.openNewTab` | Open the copied URL in a new tab. |

## Styles and appearance

| Command           | Alias                 | Argument                | What it does                                  |
| ----------------- | --------------------- | ----------------------- | --------------------------------------------- |
| `style.open`      | `style`               |                         | Open the style files that apply to this page. |
| `recipe.use`      | `recipe`              | `[name]`                | Switch recipe, or show the current one.       |
| `colorscheme.use` | `colorscheme`, `colo` | `[name]`                | Switch colorscheme, or show the current one.  |
| `appearance.use`  | `appearance`          | `[dark\|light\|system]` | Set the appearance, or show the current one.  |

## Bookmarks

| Command           | Alias       | What it does                     |
| ----------------- | ----------- | -------------------------------- |
| `bookmark.toggle` | `bookmark`  | Bookmark the page, or remove it. |
| `bookmarks.open`  | `bookmarks` | Open the bookmarks panel.        |

## Zoom

| Command      | Alias  | Argument  | What it does        |
| ------------ | ------ | --------- | ------------------- |
| `zoom.in`    | `zi`   |           | Zoom in.            |
| `zoom.out`   | `zo`   |           | Zoom out.           |
| `zoom.reset` | `z0`   |           | Reset the zoom.     |
| `zoom.set`   | `zoom` | `<level>` | Set the zoom level. |

## App

| Command        | Alias      | What it does                                    |
| -------------- | ---------- | ----------------------------------------------- |
| `app.setup`    | `setup`    | Open the setup wizard with the current choices. |
| `app.settings` | `settings` | Open the settings page.                         |
| `app.quit`     | `qa`       | Quit Kvist.                                     |
| `app.devtools` | `devtools` | Show or hide DevTools.                          |

## Commands that need a key

Some commands only make sense from a key. The `:` completion leaves them out,
because a command line cannot leave you in the mode they need:

- `find.open`, which enters find mode
- `hints.show` and `hints.hide`, which enter hint mode and leave it
- `focus.page`, `focus.chrome`, and `focus.omnibox`
- `cmdline.open`
- `insert.enter` and `insert.leave`
- `prompt.allow` and `prompt.deny`

The dotted name still runs if you type it.
