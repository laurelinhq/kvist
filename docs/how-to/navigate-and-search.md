---
title: "Navigate and search"
description: "Turn typed text into a URL or a search, and pick from suggestions."
order: 5
---

## Type in the URL bar

Press `o` in vim mode, or `Mod+L` in standard mode. Then type and press Enter.

Kvist decides what the text means in this order:

1. Text with a scheme loads as it is: `https://example.com`, `kvist://newtab`,
   `file:///tmp/page.html`.
2. Text with a dot in the first word gets `https://` in front: `example.com`,
   `docs.rs/std`, `example.com/path`.
3. Everything else goes to your search engine.

A word followed by a colon counts as a scheme. So `localhost:3000` is not
searched, and it is not a usable URL either. Write `http://localhost:3000`.
A bare IP address with a dot is a host, so `127.0.0.1:8080` loads over https.

## Pick a search engine

Set `search` in `config.toml`. The value is a URL with `{q}` where the encoded
query goes:

```toml
search = "https://duckduckgo.com/?q={q}"
```

Kvist reports a template with no `{q}` and uses DuckDuckGo instead. Without a
`search` line, Kvist uses DuckDuckGo too.

The setup wizard offers DuckDuckGo, Google, Bing, Brave Search, Kagi,
Startpage, and Ecosia. You can write any other template by hand.

## Pick from suggestions

As you type, a list opens under the bar. It holds, in this order:

1. Open tabs whose title or URL matches. Picking one switches to that tab.
2. Bookmarks that match. Picking one loads the URL.
3. History entries that match. Picking one loads the URL.

Each URL appears once, as the first kind that matched it. An open tab wins,
because switching to it beats loading the page a second time. The active tab is
left out: switching to it would do nothing.

Use the arrow keys to move, or Tab and Shift+Tab. Press Enter to pick, and
Escape to close the list. A click works too. The arrows follow the rows: an
upward list reverses them, so Up moves away from the bar.

The list shows history and bookmarks, not a search engine's suggestions. Kvist
does not send what you type to a search engine before you press Enter.

## Open a copied URL

These are vim-mode keys:

- `y` copies the current page URL.
- `p` opens the copied URL in the active tab.
- `P` opens the copied URL in a new tab.

In standard mode, run `:clipboard.yank`, `:clipboard.open`, or
`:clipboard.openNewTab`. The clipboard is the system clipboard, so `y` here and
paste elsewhere work together.

## Zoom

Zoom is remembered per origin:

| Vim key         | Standard key     | Action         |
| --------------- | ---------------- | -------------- |
| `zi`            | `Mod+=`, `Mod++` | Zoom in        |
| `zo`            | `Mod+-`          | Zoom out       |
| `z0`            | `Mod+0`          | Reset the zoom |
| `:zoom <level>` | `:zoom <level>`  | Set a level    |

A level of `0` is the original size. Each step of `1` is about 20%. Kvist
clamps the level to the range Chromium accepts.

## Search the page

Press `/` in vim mode, or `Mod+F` in standard mode, to find text on the page.
Matches jump as you type. Enter keeps the matches and closes the line. Escape
gives up.

Press `n` for the next match and `N` for the previous one, or `Mod+G` and
`Mod+Shift+G` in standard mode. Escape in normal mode clears the highlighting.
The search belongs to the tab, so switching tabs switches what is highlighted.

## Search from the new tab page

The new tab page has its own search field. It uses the same `search` template
and the same URL rules as the omnibox. The field is present in the `start`
layout; see [Theme the chrome](theme-the-chrome.md#new-tab-page).

## Use the palette instead of a bar

If the omnibox floats, there is no bar. Press `o`, or `Mod+L` in standard mode,
to open the palette over the page. Press `:` or `Mod+Shift+P` for a command line
with completion. See
[Configure the layout](configure-layout.md#use-the-command-palette).
