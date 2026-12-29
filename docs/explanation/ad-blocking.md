---
title: "Ad blocking"
description: "How the filter engine works, why it is not uBlock Origin, and what it caches."
order: 6
---

Kvist blocks ads and trackers in the browser process. It uses
[`@ghostery/adblocker-electron`](https://github.com/ghostery/adblocker) against
prebuilt ads and tracking lists.

## What gets blocked

- **Network filters** stop or redirect matching requests. Only document
  responses go through the header hook, which applies rules such as `$csp`.
- **Cosmetic filters** hide matching elements. Kvist inserts a stylesheet when
  a frame navigates. The main frame uses user origin, which can override a
  page's own `!important` rules. Child frames use author origin, so a page rule
  can win there.
- **Scriptlets** run in the main frame. Kvist wraps each one in its own
  function so helper names do not collide.

Rules such as `$generichide` match the whole URL. Kvist replaces the URL's hiding
rules after in-page navigation without rerunning scriptlets.

## Why not uBlock Origin

uBlock Origin cannot run as an extension here:

- The classic build needs a `chrome.webRequest` implementation. Electron's is
  incomplete, so the build dies.
- uBlock Origin Lite's rulesets register, but Electron never enforces them.

The same experiment is why extensions are not supported at all. Ghostery's
engine uses the same kind of lists without needing the extension APIs.

## The cache

The parsed engine is a few megabytes, cached as `adblocker-engine.bin` in the
data directory. Loading a parsed engine is much faster than parsing the lists on
every launch.

The library only invalidates that cache when its own serialization version
changes, which could pin a user to their first download forever. So Kvist checks
the file's age:

Kvist loads a valid cached engine before the first tab, even if the cache is
more than 24 hours old. A background worker fetches and parses a replacement
when the cache is old, missing, or unreadable. Each request has a 15-second
timeout. Kvist switches to a new engine only after validating and saving it.

A failed refresh leaves the previous engine and cache intact. With no usable
cache, Kvist starts without blocking and uses the first successful download
for subsequent requests and navigations.

## Generic cosmetic filters

`adblock-cosmetics = "specific"` is the default. It applies site-specific rules
and static generic CSS without monitoring the page. `"full"` also scans the main
frame and checks DOM changes for more generic rules. It does more work on pages
with many changing elements. Both levels use the same network filters and
scriptlets.

The engine skips generic hiding rules on localhost and bare IP addresses.
Use a domain name to test generic hiding.

## Toggling

`adblock` in `config.toml` turns blocking on or off. It takes precedence over
`adblock-cosmetics`. Turning it off stops new filtering and cancels any refresh.
Reload an open page to clear rules already applied or to start or stop the DOM
observer after switching levels.

`session.webRequest` allows one listener per event. Nothing else in Kvist may
claim the same events while blocking is attached.

## What is not there yet

- Per-site blocking toggles.
- User-supplied filter lists.

See [Block ads and trackers](../how-to/block-ads.md) for the steps.
