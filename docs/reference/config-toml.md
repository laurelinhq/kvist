---
title: "config.toml"
description: "Every key, its type, its default, and how an invalid value is handled."
order: 1
---

`config.toml` sets behaviour, layout, and keys. It lives in
`~/.config/kvist/config.toml`, or `$XDG_CONFIG_HOME/kvist/config.toml`.

Kvist reloads the file when you save it. An invalid value falls back to the
value below it in the config stack, and the problem appears in the status row.
A file that does not parse at all keeps the last config that parsed, so you can
fix a mistake without losing your layout.

## Top-level keys

| Key                 | Type                            | Default                    | Notes                                                                    |
| ------------------- | ------------------------------- | -------------------------- | ------------------------------------------------------------------------ |
| `recipe`            | string                          | `"modern"`                 | A look and its defaults. An unknown name falls back to `modern`.         |
| `colorscheme`       | string                          | the recipe's pick, or none | A palette. An unknown name falls back to the recipe's, then `rose-pine`. |
| `appearance`        | `"dark"`, `"light"`, `"system"` | the recipe's pick          | Light or dark chrome. `system` follows the OS.                           |
| `homepage`          | string                          | `"kvist://newtab"`         | What a new tab opens.                                                    |
| `search`            | string with `{q}`               | DuckDuckGo                 | Where non-URL text in the URL bar goes.                                  |
| `adblock`           | boolean                         | `true`                     | Turns network filtering, hiding rules, and scriptlets on or off.         |
| `adblock-cosmetics` | `"specific"`, `"full"`          | `"specific"`               | `"full"` also checks page changes for generic hiding rules.              |

Configs without a `recipe` line use `modern`, including existing configs after
an upgrade. To keep the TUI look and its vim keys, set `recipe = "tui"`.

Names for recipes, colorschemes, and presets use lowercase letters, digits, and
`-`.

`search` must contain `{q}`, the place for the encoded query. A template
without it is rejected, DuckDuckGo applies, and the problem is reported. A
previous value stays only when the whole file fails to parse.

Without a `colorscheme` line, the recipe's pick applies. When neither you nor
the recipe names one, no colorscheme loads and the token defaults stay.

```toml
recipe = "modern"
colorscheme = "violet"
appearance = "system"
homepage = "https://example.com"
search = "https://www.google.com/search?q={q}"
adblock = true
adblock-cosmetics = "specific"
```

## `[tabs]`

| Key                         | Type     | Default  | Notes                                                                                                            |
| --------------------------- | -------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `focus-page`                | boolean  | `true`   | Hands the keyboard to the page after a tab action.                                                               |
| `restore`                   | string   | `"lazy"` | Load only the selected tab on session restore. Use `"eager"` to load all tabs.                                   |
| `unload-after`              | duration | `"30m"`  | Unload eligible background tabs after this much inactivity.                                                      |
| `freeze-after`              | duration | `"off"`  | Pause eligible background pages without releasing memory.                                                        |
| `unload-on-memory-pressure` | boolean  | `false`  | Check available system memory every 15 seconds. Below 5%, unload one eligible least recently used tab per check. |

Use `"off"` or a positive whole number followed by `s`, `m` or `h`, such as
`"90s"`, `"5m"` or `"2h"`. Both timers start when a tab goes into the
background. Unloading takes priority if both are due. Memory pressure works
even if both timers are off. See [Manage tab memory](../how-to/manage-tab-memory.md).

Vim keys reach main only from a focused webContents. With `focus-page = false`,
a tab switch leaves the keyboard on the chrome.

`tabs.orientation` is removed. Use `[layout.tabs] region` instead. Kvist
reports the old key as a problem.

## `[input]`

| Key    | Type   | Default             | Notes                                         |
| ------ | ------ | ------------------- | --------------------------------------------- |
| `mode` | string | the recipe's preset | A key preset: `vim`, `standard`, or your own. |

With the default `modern` recipe, the mode is `standard`. An unknown preset
falls back to the recipe's preset, then `vim` if that preset is also unknown.
An unknown key in this table is reported.

## `[keys]`

Bindings that go over the preset. Each sub-table is a key table: `chords`,
`normal`, `insert`, `hint`, or `prompt`.

```toml
[keys.chords]
"Mod+Shift+K" = "tab.close"

[keys.normal]
"J" = "tab.next"
"x" = "" # unbinds x
```

An empty string unbinds the key. See [Rebind keys](../how-to/rebind-keys.md) for
notation and [Keybindings](keybindings.md) for the defaults.

## `[layout.<element>]`

One table per element: `tabs`, `omnibox`, `bookmarks`, `downloads`, `status`,
`find`, and `completion`.

| Key        | Type    | Default            | Notes                                                                     |
| ---------- | ------- | ------------------ | ------------------------------------------------------------------------- |
| `region`   | string  | depends on element | `top`, `bottom`, `left`, `right`, `floating`, `integrated`, or `overlay`. |
| `order`    | integer | depends on element | Sorts elements inside one region.                                         |
| `size`     | length  | the theme's        | `px`, `ch`, `em`, `rem`, `%`, `vw`, or `vh`.                              |
| `visible`  | boolean | `true`             | What `false` does depends on the element.                                 |
| `autohide` | boolean | `false`            | Tabs only.                                                                |

`[layout.omnibox]` also takes `address-in-tabs`, a boolean, `false` by default.
With `region = "floating"`, it shows the active site as a button in the tab
strip that opens the palette. It has no effect with any other region.

Not every element accepts every region. `completion` accepts only `overlay`.
`omnibox` accepts `top`, `bottom`, `floating`, and `integrated`. The others
accept any edge. `integrated` puts the URL field inside the tab strip, which
keeps its own `region` and `order`. There, the omnibox's `size` is the field's
width in a row, capped at 40% of the strip. In a side column, the tabs' `size`
sets the width.
A region or `autohide` that the element does not support is rejected, and the
recipe's value or the default applies. A file that fails to parse keeps the
previous values.

```toml
[layout.tabs]
region = "left"
size = "30ch"

[layout.omnibox]
region = "floating"
size = "80ch"
address-in-tabs = true
```

See [Configure the layout](../how-to/configure-layout.md) for defaults and
behaviour.

## `[downloads]`

| Key   | Type   | Default                | Notes                                       |
| ----- | ------ | ---------------------- | ------------------------------------------- |
| `dir` | string | XDG download directory | A leading `~` or `~/` expands to your home. |

```toml
[downloads]
dir = "~/downloads"
```

See [Manage downloads](../how-to/manage-downloads.md) for the fallback order.

## `[newtab]`

| Key        | Type            | Default          | Notes                            |
| ---------- | --------------- | ---------------- | -------------------------------- |
| `timezone` | string          | your system zone | An IANA name or `UTC±n`.         |
| `links`    | array of tables | GitHub, YouTube  | Quick links on `kvist://newtab`. |

Each link has `name` and `url`:

```toml
[newtab]
timezone = "Europe/Stockholm"

[[newtab.links]]
name = "github"
url = "https://github.com"

[[newtab.links]]
name = "youtube"
url = "https://youtube.com"
```

The link list is all-or-nothing. One entry without a `name` or `url` keeps the
whole default list. Setting links replaces the default list; it does not add to
it.

An invalid timezone falls back to the system zone and is reported.

## Validation rules

Kvist reports these problems in the status row:

- A value of the wrong type.
- A missing `{q}` in `search`.
- An unknown region, or a region the element does not support.
- An `autohide` on an element other than tabs.
- A size without a supported unit.
- An invalid timezone.
- A malformed link entry.
- An unknown key inside `[input]` or a `[layout.<element>]` table.
- A removed key, such as `tabs.orientation`.
- A key notation or command that Kvist cannot parse. See
  [Rebind keys](../how-to/rebind-keys.md#read-the-conflicts).

Unknown top-level keys are ignored. A file that does not parse keeps the last
config, and the parse error is reported.
