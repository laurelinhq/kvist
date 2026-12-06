---
title: "What Kvist is"
description: "The platform choice, what it costs, who it is for, and what it leaves out."
order: 2
---

Kvist is a browser built to be reshaped. It runs on Electron and Chromium, and
its chrome is a layer you edit with plain-text files. This page covers the
trade-offs behind that choice, who it is for, and what it leaves out.

## A real engine and a chrome you can edit

A browser needs a rendering engine that behaves like the web expects. Writing
one is not the interesting part of this project. Chromium is that engine, and
Electron makes it available without forking it.

The other half is the chrome: the window, the tabs, the URL bar, the command
line. In Kvist that half is TypeScript and Svelte. You can replace it with a
config file and a stylesheet. Vite reloads it while you work, so the loop from
an idea to a running change is short.

Forking Chromium would also give a custom chrome, but you would owe a patch and
a rebuild for every Chromium change. Electron already does that work, and its
API is the seam the chrome sits on. Writing another Electron would be pointless:
there is no reason to expect a better job than the maintainers already do.

## What this costs

Chromium uses a lot of memory and CPU. A browser built on it will too. Kvist is
not trying to be the fastest or the leanest browser, which is also why it is
not a Rust project. Lightness is not the goal.

The goal is a browser you can reshape: keys, theme, layout, and the behaviour
of the chrome itself, all from plain text.

## Who it is for

People who want a browser they can shape:

- People who theme their tools and want the browser to follow.
- People who prefer plain-text config they can read, diff, and version, with a
  settings page for common choices.
- People who want the keyboard to work their way. Kvist ships with the standard
  browser shortcuts and with modal vim keys.
- People who want a starting point to change, not one fixed layout. A recipe
  sets the look, the layout, and the keys, and every part stays yours to edit.

Kvist does not assume vim or a terminal look. The `modern` and `neobrutalism`
recipes use the shortcuts of a usual browser. The `tui` recipe is there for
people who want the terminal-style look and vim keys.

You do not need to write code to use Kvist. You do need to be comfortable
editing text files and reading the occasional problem in the status row.

## Scope

Some things are out of scope, and that is on purpose:

- **Being a daily browser for everyone.** Kvist is early, and it is a personal
  project. Expect missing features and breaking changes.
- **Extensions.** Electron implements too little of the `chrome.*` API for
  extensions to be broadly viable. Unpacked-extension loading, Bitwarden, and
  store integration are parked rather than queued. They deserve dedicated design
  thought this project is not giving them yet.
- **Sync.** History and bookmark sync are not planned.
- **A GUI for everything.** The settings page covers layout, tokens, and setup
  choices. The rest stays in `config.toml` on purpose.

Work that is still open, with no promised date:

- Per-site blocking toggles and user filter lists.
- A history page. History exists in the database and feeds the URL bar, but has
  no page of its own.
- A custom sidebar. The width token exists; the element does not.
