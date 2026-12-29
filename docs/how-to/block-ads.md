---
title: "Block ads and trackers"
description: "Turn blocking on or off, and know what gets blocked."
order: 11
---

Kvist blocks ads and trackers by default. It filters network requests and hides
page elements.

## Turn it on or off

Set `adblock` in `config.toml`:

```toml
adblock = true # the default
```

Save the file. Network filtering changes without a restart. Reload an open
page to clear rules already applied there or to start or stop checking page
changes.

## Hide more page elements

The default, `"specific"`, applies site-specific rules and a small set of
generic rules. To also check the page for generic matches as it changes, set:

```toml
adblock-cosmetics = "full"
```

Save the file and reload the page. Both levels keep network filtering the same.
When `adblock = false`, neither level filters pages.

## Know what is blocked

Kvist uses
[`@ghostery/adblocker`](https://github.com/ghostery/adblocker) against the
prebuilt ads and tracking lists. It blocks both kinds of filter:

- **Network filters** stop a request before it leaves the browser.
- **Cosmetic filters** hide page elements. In the main frame, a page's own
  `!important` cannot override those rules.
- **Scriptlets** run in an isolated wrapper, so one scriptlet's globals do not
  break the next.

A page served from a bare IP address gets none of the generic cosmetic
filters, because those rules are keyed on real domains.

## The filter cache

Kvist uses the cached engine as soon as it starts, even if the cache is more
than 24 hours old. It refreshes old or missing lists in the background.

Without a usable cache, browsing starts without blocking. New requests are
filtered once the lists are ready. Reload any page opened before that to apply
the hiding rules. If the refresh fails, Kvist keeps the old lists if it has
them and tries again on the next launch or when you turn blocking off and on.

## Why not uBlock Origin

uBlock Origin cannot run as an extension on Electron:

- The classic build needs a `chrome.webRequest` implementation that Electron
  does not ship.
- uBlock Origin Lite's rules load, but Electron never enforces them.

Kvist uses the same kind of lists with a different engine. Extensions are not
supported at all right now. See the
[ad blocking explanation](../explanation/ad-blocking.md) for the full reason.

## See also

- [File locations](../reference/file-locations.md): where the engine cache is.
- [Ad blocking explanation](../explanation/ad-blocking.md).
