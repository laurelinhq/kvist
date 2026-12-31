---
title: "Navigate and search"
description: "Turn typed text into a URL or a search, and pick from suggestions."
order: 5
---

## Type in the URL bar

Press `Mod+L`. Then type and press Enter.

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
3. History entries whose URL or latest title matches, most recently visited
   first. Picking one loads the URL.

Each URL appears once, as the first kind that matched it. An open tab wins,
because switching to it beats loading the page a second time. The active tab is
left out: switching to it would do nothing.

If Kvist cannot update its history index, it hides history suggestions.
You can still search tabs and bookmarks. If your disk is full, free some
space and restart Kvist to rebuild the index.

Use the arrow keys to move, or Tab and Shift+Tab. Press Enter to pick, and
Escape to close the list. A click works too. The arrows follow the rows: an
upward list reverses them, so Up moves away from the bar.

The list shows history and bookmarks, not a search engine's suggestions. Kvist
does not send what you type to a search engine before you press Enter.

## Open a copied URL

Run `:clipboard.yank` to copy the current page URL. Run `:clipboard.open` to
open it in the active tab, or `:clipboard.openNewTab` to open it in a new tab.
The clipboard is the system clipboard, so the URL is there for any other app.

In vim mode, `y`, `p`, and `P` do the same.

## Zoom

Zoom is remembered per origin:

| Key              | Action         |
| ---------------- | -------------- |
| `Mod+=`, `Mod++` | Zoom in        |
| `Mod+-`          | Zoom out       |
| `Mod+0`          | Reset the zoom |
| `:zoom <level>`  | Set a level    |

A level of `0` is the original size. Each step of `1` is about 20%. Kvist
clamps the level to the range Chromium accepts.

## Search the page

Press `Mod+F` to find text on the page. Matches jump as you type. Enter keeps
the matches and closes the line. Escape gives up.

Press `Mod+G` for the next match and `Mod+Shift+G` for the previous one. The
search belongs to the tab, so switching tabs switches what is highlighted.

## Search from the new tab page

The new tab page has its own search field. It uses the same `search` template
and the same URL rules as the omnibox. To change its appearance, see
[Theme the chrome](theme-the-chrome.md#new-tab-page).

## Resume browsing

On `kvist://newtab`, open **Resume browsing** to see up to three recent
pages. Select a title to open it in the current tab. To hide the list,
select **Resume browsing** again.

The list starts closed. Kvist reads your local history for this list only
when you expand it. It checks the last 32 visits, skips duplicate addresses
and shows only HTTP and HTTPS pages without credentials in the address.

## Use the palette instead of a bar

If the omnibox floats, there is no bar. Press `Mod+L` to open the palette over
the page. Press `Mod+Shift+P` for a command line with completion. See
[Configure the layout](configure-layout.md#use-the-command-palette).
