---
title: "File locations"
description: "Where Kvist reads config, writes data, and serves its local pages."
order: 5
---

Kvist follows the XDG base directory spec on every platform. The variables fall
back to the usual Linux paths.

## Config directory

`$XDG_CONFIG_HOME/kvist/`, or `~/.config/kvist/`.

| Path            | What it holds                                             |
| --------------- | --------------------------------------------------------- |
| `config.toml`   | Behaviour, layout, and key overrides.                     |
| `config.css`    | The look. Also holds the settings page's managed block.   |
| `recipes/`      | Your recipes: `<name>.css` and an optional `<name>.toml`. |
| `colorschemes/` | Your palettes: `<name>.css`.                              |
| `keymaps/`      | Your key presets: `<name>.toml`.                          |
| `styles/`       | Per-site CSS for web pages: any `*.css` file.             |

Kvist creates `recipes/`, `colorschemes/`, and `keymaps/` if they are missing.
You create the files inside them.

`config.toml` and `config.css` are hand-edited. Kvist writes them only when a
command or a settings save asks for it:

- `:recipe`, `:colorscheme`, and `:appearance` each set their own line.
- The setup wizard creates the files on a first run.
- The settings page patches changed fields and its managed CSS block.

The styles directory lives here rather than under a settings key because it is
a fixed, hand-edited location, like the two config files.

## Data directory

`$XDG_DATA_HOME/kvist/`, or `~/.local/share/kvist/`.

| Path                   | What it holds                                                                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kvist.sqlite`         | History, bookmarks, session, and zoom.                                                                                                                                        |
| `kvist.db`             | The older database name. Kvist deletes it when it prepares `kvist.sqlite`, without migrating its data. Back it up before you start Kvist. Its presence still stops first-run. |
| `adblocker-engine.bin` | The cached filter engine.                                                                                                                                                     |
| Chromium profile state | Cookies, cache, local storage, and service workers.                                                                                                                           |

Saved sessions in `kvist.sqlite` include tab URLs, titles, icon URLs and
navigation history. Chromium’s page state can include scroll positions and
form values. These records are not encrypted by Kvist. Treat the database
and its backups as private.

While Kvist runs, it saves only the URLs, titles and order of your tabs, and
the size and position of the window. It adds icon URLs and navigation history
when you quit. The saved session also records whether Kvist closed normally.

If you save a session in an older version that stores only URLs, Kvist
clears the previous navigation history and form data from the saved
session. Existing backups can still contain that data.

Kvist points Electron's `userData` and `sessionData` at this directory. On
Linux, Electron would otherwise put the Chromium profile under
`$XDG_CONFIG_HOME`, among your hand-edited files.

Crash dumps go to `$XDG_CACHE_HOME/kvist/crashpad/`, or
`~/.cache/kvist/crashpad/`.

## Downloads

The first of these that is set:

1. `[downloads] dir` in `config.toml`.
2. `$XDG_DOWNLOAD_DIR`.
3. Electron's download path, which reads `user-dirs.dirs` on Linux.
4. `~/Downloads`, when the answer above is the home directory itself.

## Local pages

Kvist serves these pages from its own `kvist://` scheme:

| URL                | Page                                           |
| ------------------ | ---------------------------------------------- |
| `kvist://newtab`   | The new tab page. Also the default `homepage`. |
| `kvist://error`    | The page shown when a navigation fails.        |
| `kvist://settings` | The settings page, opened by `:settings`.      |

A local page gets the shared reset, tokens, recipe, colorscheme, and your
`config.css`, so it themes like the chrome. Its own `style.css` is applied on
top.

The new tab page reads `config.json` for its links.
Only the top-level new tab page can request recent pages from
`kvist://newtab/recent`. It does so when you open **Resume**.

The settings page talks to main over the scheme's own handler; only requests
from the `kvist://settings` frame are accepted.
