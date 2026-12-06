---
title: "Scripts"
description: "The pnpm scripts, the toolchain behind them, and the contributor rules."
order: 6
---

The toolchain is [Vite+](https://npmjs.com/package/vite-plus). `vp` is the entry
point behind every script. The `pnpm` scripts in `package.json` map to `vp`
subcommands.

Node must be 24.11.0 or later. `.node-version` pins the major version. The
package manager is pnpm.

| Script              | Command                             | What it does                                                   |
| ------------------- | ----------------------------------- | -------------------------------------------------------------- |
| `pnpm dev`          | `vp dev`                            | Vite dev server and Electron, with hot reload.                 |
| `pnpm build`        | `vp build`                          | Production build into `dist/`.                                 |
| `pnpm check`        | `effect-tsgo vp check`              | Format, lint, and typecheck. `--fix` autofixes.                |
| `pnpm test`         | `vp test`                           | Vitest, which Vite+ bundles.                                   |
| `pnpm package`      | build, then electron-builder        | Unpacked app under `release/`, for a quick try.                |
| `pnpm package:dist` | build, then `tools/package/dist.ts` | Installers for this platform under `release/`.                 |
| `pnpm icons`        | `node tools/icons/generate.ts`      | Regenerate `src/shared/styles/icons.css` from `lucide-static`. |

`pnpm install` also runs `install-electron` after the install finishes.

## Contributor rules

Two imports are easy to get wrong:

- Import test helpers from `vite-plus/test`, not `vitest`. Vite+ bundles vitest
  and does not expose it as a resolvable dependency.
- Import `defineConfig` from `vite-plus`, not `vite`. The `fmt` and `lint`
  config lives there.

## Icons

Every icon is a token. `src/shared/icons/roles.ts` maps a role to a Lucide name,
and `pnpm icons` writes `src/shared/styles/icons.css` from `lucide-static`.

`lucide-static` is pinned to an exact version, so an icon upgrade is a reviewed
change to `icons.css`. A test fails when the roles and the generated CSS drift
apart.

## Tests

| Kind                | What it covers                                                                       |
| ------------------- | ------------------------------------------------------------------------------------ |
| `*.program.test.ts` | Pure programs: given a model and a Msg, assert model, Cmds, and Msgs.                |
| `*.effects.test.ts` | Interpreters against test layers: in-memory SQLite, recorder fakes, and `TestClock`. |
| `*.test.ts`         | Modules with pure logic, such as bounds, paths, and parsers.                         |

Tests use `@effect/vitest` `it.effect` and `layer(...)`. There is no module
mocking; layers make it unnecessary.

A test that says "Vitest failed to find the current suite" after a dependency
change is reading a stale transform. Delete `node_modules/.vitest-cache`.

## Local UI testing

There is a real display. Build once, so `dist/main/index.js` exists on a fresh
checkout, then launch detached and drive the chrome over CDP:

```sh
pnpm build
setsid ./node_modules/.bin/electron . --remote-debugging-port=9222 \
  > /tmp/kvist.log 2>&1 < /dev/null &
```

`http://127.0.0.1:9222/json/list` lists the targets. The chrome's title is
`Kvist`. Connect to its `webSocketDebuggerUrl` and use `Runtime.evaluate` to
click and read computed styles.

CDP cannot test key bindings: `Input.dispatchKeyEvent` injects below the level
`before-input-event` hooks into, so main never sees those keys. Launch with
`--inspect=9229` as well and call `webContents.sendInputEvent` from the main
process instead.

Focus tests need the window frontmost. Chromium fires no `focusin` or
`focusout` while the window is in the background.

Nothing driven by the rendering lifecycle runs while the display is blanked or
the window is occluded. `requestAnimationFrame` stops, and so do `scroll`
events. Check with a frame counter before concluding that a handler is broken.

## See also

- [Cut a release](../how-to/release.md).
- [Architecture](../explanation/architecture.md): the rules the code follows.
- [`AGENTS.md`](../../AGENTS.md): the full contributor notes, including the
  styling rules and known traps.
