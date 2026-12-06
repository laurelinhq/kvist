---
title: "Ad blocking"
description: "How the filter engine works, why it is not uBlock Origin, and what it caches."
order: 6
---

Kvist blocks ads and trackers in the browser process. It uses
[`@ghostery/adblocker-electron`](https://github.com/ghostery/adblocker) against
prebuilt ads and tracking lists.

## What gets blocked

- **Network filters.** The engine attaches to the default session's web
  requests and stops a matching request before it leaves the browser.
- **Cosmetic filters.** The engine hides matching elements by injecting a
  stylesheet at user origin, so a page's own `!important` cannot keep a hidden
  element visible.
- **Scriptlets.** uBO-style scriptlets run in the page. The library executes
  each at top level, where scriptlets' helpers share one global scope and every
  second declaration dies on a redeclaration. Kvist wraps each one in its own
  function, so they no longer collide.

The stylesheet is URL-scoped, because rules such as `$generichide` match the
whole URL rather than one document. It is replaced on each navigation.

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

- An engine older than 24 hours is refetched.
- If the refetch fails, the stale engine is used. Stale lists beat none.
- A list request times out after 15 seconds. The engine loads before the first
  window opens, and a hung socket must not stall startup.
- If the first download fails completely, Kvist starts without blocking. A
  browser without blocking beats no browser.

## Generic cosmetic filters

Cosmetic filters that are not tied to a specific site are keyed on real domains.
A page served from a bare IP address gets none of them. This is not a bug in
Kvist; the filter lists do not describe that case.

Test cosmetic filtering against a real site. Localhost and bare IPs read as
false negatives.

## Toggling

`adblock` in `config.toml` turns blocking on or off, live. The engine is built
on first use and attached to `session.defaultSession`.

Turning it off stops new filtering. It does not remove hiding rules already
injected into open pages, so reload a page to clear them.

`session.webRequest` allows one listener per event. Nothing else in Kvist may
claim the same events while blocking is attached.

## What is not there yet

- Per-site blocking toggles.
- User-supplied filter lists.

See [Block ads and trackers](../how-to/block-ads.md) for the steps.
