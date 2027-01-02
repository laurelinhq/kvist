# Scripts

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
| `pnpm bench`        | `vp test bench`                     | Vitest benchmarks of pure code. A trend, never a gate.         |
| `pnpm drive`        | `node tools/drive/drive.ts`         | Run and drive an isolated Kvist in the background.             |
| `pnpm perf`         | `node tools/perf/perf.ts`           | Measure memory and responsiveness; `check` fails on a budget.  |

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

`pnpm drive` launches an isolated Kvist in agent mode and drives it over a
Unix socket. It builds first when `dist/main/index.js` is missing. One `start`
or `stop` runs at a time in a checkout. The lock is a SQLite transaction on
`.drive/lock.db`, so a drive that crashes releases it. The next `start` or
`stop` removes a staged profile left by an interrupted setup.

```sh
pnpm drive start
pnpm drive keys tab "G"
pnpm drive settle
pnpm drive state main tabs.activeId
pnpm drive shot --out /tmp/shot.png
pnpm drive restart          # quit, then start again in the same profile
pnpm drive restart --kill   # crash instead of quitting
pnpm drive stop
```

A running Kvist saves its session 3 s after a change. `settle` does not wait
for that, so wait 4 s before `restart --kill` when you test session restore.

Agent mode uses a temp profile, so your own Kvist can stay open and your
history is not touched. The window never comes to the front and has no dock
icon. It keeps rendering while covered, minimised or on another Space, and DOM
focus events fire in the background. `pnpm drive help` lists every command.

Use `overlay`, `palette` and `setup` with `state`, `dispatch` or `log` to
inspect a slice of the chrome loop. For example, `pnpm drive state overlay
state` reads the same value as `pnpm drive state chrome overlay.state`.
Merged logs, `settle` and perf count the loop once. With `eval`, `keys`
and `shot` the same names target the child documents, which only exist
after their first use. Check `pnpm drive targets` for visibility.

Use `page` or `page:<id>` to inspect a tab's preload. `dispatch page` accepts
page commands such as `{"_tag":"ScrollRequested","command":"top"}`. Main checks
the command and sends it through the same bridge as normal input.

A few paths need native focus, which cannot be emulated: the palette's `blur`
dismiss, the setup wizard's `focus` handler, and insert mode on a focused page
field. Run `pnpm drive raise` before testing those.

A locked or blanked screen still stops rendering.

## Performance

`pnpm perf run` plays fixed scenarios against an isolated Kvist and writes
results to `.perf/results/`. `pnpm perf compare` puts two results side by
side. See [Performance](performance.md).

## See also

- [Cut a release](release.md).
- [Architecture](architecture.md): the rules the code follows.
- [`AGENTS.md`](../AGENTS.md): the full contributor notes, including the
  styling rules and known traps.
