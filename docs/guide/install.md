---
title: "Install & run"
description: "Build Kvist from source, run it, and cut a release."
order: 2
---

There are no published releases yet, to use it, build from source.

You need Node 24.11.0 or later (`.node-version` pins the major version) and
pnpm.

```sh
pnpm install
```

```sh
pnpm dev           # vite dev server + electron, with hot restart/reload
pnpm build         # production build
pnpm package       # build + unpacked app under release/, for a quick try
pnpm package:dist  # build + installers for this platform under release/
pnpm check         # format + lint + typecheck in one pass (--fix to autofix)
pnpm test          # vitest, via vp
```

The toolchain is [Vite+](https://npmjs.com/package/vite-plus). `vp` is the
entry point behind every script above.

## Releasing

Bump `version` in `package.json` and merge to `main`. The Release workflow
builds Linux, macOS and Windows installers and opens a draft GitHub release
for `v<version>`. Check the files, then publish the draft. Publishing creates
the tag. A version with a suffix, like `1.0.0-beta.1`, becomes a pre-release.

Pull requests that change the Release workflow or `tools/package/` run the
same builds without releasing.

The macOS app is signed ad hoc, without an Apple Developer ID. The first
time you open it, macOS says it cannot verify the developer. Open
**System Settings → Privacy & Security** and choose **Open Anyway**. Windows
builds are not signed, so SmartScreen warns about them.

## Source layout

```
src/main/       Electron main: window, tab manager, vim mode machine, config loading, XDG paths
src/preload/    contextBridge only; exposes window.kvist to the chrome
src/renderer/   Svelte chrome (tab strip, omnibox, command line); components in lib/
src/overlay/    the completion list's own view, above the page
src/palette/    the command palette's own view, above the page
src/shared/     Types and IPC channel names imported by all of them
```

There are two preloads. `index.ts` is the chrome's bridge and exposes
`window.kvist`. `page.ts` runs in every tab and deliberately exposes nothing,
since a web page must never reach that API.

See [`AGENTS.md`](../../AGENTS.md) for the deeper architectural notes: process
model, the vim mode machine, IPC conventions, styling rules, and known
gotchas.
