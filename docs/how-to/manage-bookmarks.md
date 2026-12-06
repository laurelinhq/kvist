---
title: "Manage bookmarks"
description: "Bookmark a page, open the panel, and remove rows."
order: 10
---

## Bookmark a page

Press `B`. Kvist bookmarks the page with its title and URL.

Press `B` again on a page that is already bookmarked. Kvist removes every
bookmark that page has.

In standard mode the key is `Mod+D`.

## Open the bookmarks panel

Press `gb` in vim mode, or `Mod+Shift+O` in standard mode, or run
`:bookmarks`. The panel lists the newest bookmark first, and the keyboard
starts in its filter. Type to narrow the list by title or URL.

| Key                   | Action                         |
| --------------------- | ------------------------------ |
| Down, Tab, Ctrl+n     | Next row                       |
| Up, Shift+Tab, Ctrl+p | Previous row                   |
| Enter                 | Open the row in the active tab |
| Shift+Delete          | Delete the row                 |
| Escape                | Close the panel                |

A click opens a row too, and each row's `x` button deletes it.

Opening a bookmark closes the panel and hands the keyboard back to the page.
Deleting a row removes only that row; other bookmarks for the same URL stay.

## Find a bookmark from the URL bar

Bookmarks appear in the URL bar's suggestions as you type, after open tabs and
before history. Picking one loads it. See
[Navigate and search](navigate-and-search.md).

## Store

Bookmarks live in the Kvist database, so they survive a restart. The database
is in the data directory; see [File locations](../reference/file-locations.md).

## Hide the panel

```toml
[layout.bookmarks]
visible = false
```

The panel shows only while it is open, so this changes little. The panel still
opens with `gb`. `gb` is a key, not a command-line call, so it works while the
element is hidden.
