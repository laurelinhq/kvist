---
title: Manage tab memory
description: Unload background tabs, keep important pages running and tune session restore.
order: 12
---

## Bring back your last session

Kvist opens your homepage when it starts. To reopen the tabs you had when
you last quit, run `:session.restore`. You can run it until you quit, but
each session comes back only once.

After a crash, a force quit or a power loss, Kvist asks whether to restore
your tabs. You can keep browsing while it asks:

- Answer `restore` to reopen the tabs. If you have not used the homepage,
  they replace it.
- Answer `discard` to go on without them. Until you quit, `:session.restore`
  can still bring them back.
- If you quit without answering, Kvist asks again next time. **It does not
  save the tabs you opened in the meantime**, so answer first if you want to
  keep them.

Kvist saves your open tabs about three seconds after you open, close,
select or navigate one. After a crash you can lose the changes made in those
last seconds. Tabs saved this way come back with their address and title, but
without back and forward history, scroll positions or form values. Those are
saved only when you quit.

Closing your last tab clears the session. Kvist still remembers the size and
position of the window. There are two exceptions, where your old tabs can
still come back:

- If you close the homepage without following a link, entering an address or
  opening another tab, Kvist keeps the earlier session. Text you only typed
  on the homepage is not saved. Kvist still remembers the window.
- If you close the window while Kvist asks whether to restore, Kvist saves
  nothing. The saved session stays as it was, and Kvist does not remember the
  window's current size and position.

When you restore a session, Kvist loads only the selected tab.
Dimmed tabs are **dormant**. They have no running page. Click one, switch to
it with the keyboard or select it in the omnibox to load it again.
Kvist waits for the page to provide its icon instead of fetching the
saved icon when you restore a session.

## Free memory now

- Run `:tab.unload 3` to unload the third tab, or `:tab.unload last` for the
  last one. You stay on the current tab.
- Run `:tab.unload-others` to unload all eligible background tabs.
- To keep a page running, select it and run `:tab.keep-loaded`. Run the same
  command again to remove protection. This choice ends when you close the
  tab or window.

Unloading does not close a tab or add it to the list of closed tabs.

## Tune background tabs

To pause scripts after five minutes and unload pages after an hour, edit
the `[tabs]` section of `config.toml`:

```toml
[tabs]
freeze-after = "5m"
unload-after = "1h"
unload-on-memory-pressure = true
```

A frozen page keeps its memory. Its timers pause until it wakes. If Kvist
cannot resume a tab, select it again to retry. Freezing is off by default.
Kvist normally unloads idle tabs after 30 minutes.
Low-memory unloading is separate and off by default. Turn it on to let
Kvist unload the least recently used eligible tab before the timer expires.
If overdue tabs cannot safely unload, Kvist tries the next eligible tab
when memory is low.

To keep every tab running, set both timers to `"off"`, leave memory-pressure
unloading off and set `restore = "eager"`. The restore option takes effect
the next time you restore a session.

## Know what stays live

Kvist never freezes or unloads the active tab. It skips pages that are
loading, opening another tab, playing audio or video, downloading, or
waiting for permission or an external app prompt. It also skips pages
with DevTools open, settings previews and pages with frames where it
cannot check for edits. After camera or microphone access, the page stays
protected until you navigate away. Manual unloading follows the same rules.
Before unloading, Kvist asks the page again about edits. If the page does
not respond, Kvist keeps it loaded. Selecting a tab cancels its pending
check. Changing the automatic unload settings cancels pending automatic
checks.

Kvist also protects edits it detects. If you submit a form and stay on
the same page, Kvist cannot tell whether the submission succeeded.
A form reset clears protection only for fields that still belong to that
form and return to their defaults. If a field moves or disappears, Kvist
may keep the page loaded until you navigate away.

Kvist uses browser-generated editing events. Some custom editors keep
drafts in scripts without those events. Kvist cannot detect those drafts.
Use `:tab.keep-loaded` while working in those editors, and save before
closing the window.

## What comes back

When you wake an unloaded tab, or restore a session after quitting normally,
Kvist restores back and forward history and the scroll positions and form
values Chromium saved. Chromium updates this information periodically.
The most recent changes may be missing, and scripts start over. Save
important work before quitting.

If Kvist cannot save a tab’s history or it exceeds 2 MiB, the tab stays
live. On restart, a missing, invalid or oversized history falls back to the
page URL. If Chromium rejects valid saved history, Kvist keeps the Back
and Forward entries when it saves the fallback page. If the fallback
redirects, the original address stays one step back in history. If the
page stays at the same address, Kvist uses newer form and scroll state
when Chromium has captured it. A later navigation to a different
address, or a full page load, uses the live history. If reopening a
restored tab starts a download instead of loading a page, the tab stays
in the strip.

Kvist also reopens browser pages such as `view-source:` by URL.
It skips invalid URLs, `javascript:` URLs and links that open external apps.
The [local database](../reference/file-locations.md) can contain form values.

See [tab settings](../reference/config-toml.md#tabs) and
[tab commands](../reference/commands.md#tabs).
