---
title: "Ad blocking"
description: "Built-in ad and tracker blocking with EasyList and uBlock Origin lists."
order: 5
---

On by default, and toggled live with `adblock` in `config.toml`. Kvist blocks
both network requests and page elements using the prebuilt EasyList and
uBlock Origin lists, via
[`@ghostery/adblocker`](https://github.com/ghostery/adblocker).

The filter engine is downloaded on first run and cached under
`$XDG_DATA_HOME/kvist/`, so later launches are offline and instant. If that
first download fails, Kvist starts without blocking rather than not starting.

This is deliberately not uBlock Origin itself. uBlock cannot run as an
extension on Electron: the classic build needs a `chrome.webRequest`
implementation Electron does not ship, and uBlock Origin Lite's rules load
but are never enforced. Same lists, different engine.
