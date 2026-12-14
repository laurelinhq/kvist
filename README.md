# Kvist

<div align="center">
  <img width="256" height="256" alt="kvist-gradient-transparent" src="https://github.com/user-attachments/assets/943b0d97-89d9-4aa9-a81d-c2e95bec3dea" />
</div>

A hackable, highly configurable browser: Electron and Chromium underneath,
Svelte 5 chrome on top, and plain-text config files for the look, the layout,
and the keys.

Kvist ships with recipes: complete starting points that range from a
terminal-style, vim-driven browser to a familiar browser with standard
shortcuts.

> **Status:** early and incomplete. This is a personal hobby project. Expect
> missing features, rough edges, and breaking changes to config format and
> keybindings.

The documentation lives in [`docs/`](docs/), split into tutorials, how-to
guides, reference, and explanation. Start with
[Get started](docs/tutorials/get-started.md).

| Part                                             | What it covers                                      |
| ------------------------------------------------ | --------------------------------------------------- |
| [Tutorials](docs/tutorials/get-started.md)       | Install, first run, and the first keys              |
| [How-to guides](docs/how-to/configure-layout.md) | Layout, theming, keys, settings, recipes, downloads |
| [Reference](docs/reference/config-toml.md)       | `config.toml`, keys, commands, tokens, paths        |
| [Explanation](docs/explanation/what-kvist-is.md) | What Kvist is, configuration, recipes, ad blocking  |

## Install & run

Download Kvist for macOS, Windows, or Linux from
[GitHub Releases](https://github.com/laurelinhq/kvist/releases). See
[Get started](docs/tutorials/get-started.md) for platform requirements,
installation, and first run.

## Development

Build from source with Node 24.11.0 or later and pnpm:

```sh
git clone https://github.com/laurelinhq/kvist.git
cd kvist
pnpm install
pnpm dev     # vite dev server + electron, with hot restart/reload
pnpm check   # format + lint + typecheck
pnpm test
```

To build a local app or installer outside the dev server:

```sh
pnpm package       # unpacked app under release/
pnpm package:dist  # installers for this platform under release/
```

See [Scripts](internal/scripts.md) for every script, and
[Cut a release](internal/release.md) for releasing. For the deeper architectural
notes, read [`AGENTS.md`](./AGENTS.md) and
[`internal/architecture.md`](internal/architecture.md). Contributor docs live
in [`internal/`](internal/README.md).

When you change behaviour, update the matching page in `docs/`.

## License

[MIT](./LICENSE)
