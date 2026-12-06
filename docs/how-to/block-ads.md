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

Save the file. The change applies without a restart. Turning blocking off stops
new filtering, but hiding rules already injected into an open page stay until
you reload that page.

## Know what is blocked

Kvist uses
[`@ghostery/adblocker`](https://github.com/ghostery/adblocker) against the
prebuilt ads and tracking lists. It blocks both kinds of filter:

- **Network filters** stop a request before it leaves the browser.
- **Cosmetic filters** hide page elements. They are injected at user origin, so
  a page's own `!important` cannot keep a hidden element visible.
- **Scriptlets** run in an isolated wrapper, so one scriptlet's globals do not
  break the next.

A page served from a bare IP address gets none of the generic cosmetic
filters, because those rules are keyed on real domains.

## The filter cache

Kvist caches the filter engine in the data directory as
`adblocker-engine.bin`. It refetches the lists when the cached engine is more
than 24 hours old. A fetch that fails falls back to the cached engine.

If the very first download fails, Kvist starts without blocking rather than
failing to start. A later launch tries again. A list request times out after
15 seconds, so a hung socket cannot stall startup.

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
