# Kvist

A hackable, highly configurable browser: Electron and Chromium underneath,
Svelte 5 chrome on top, and plain-text config files for the look, the layout,
and the keys.

Kvist ships with recipes: complete starting points that range from a
terminal-style, vim-driven browser to a familiar browser with standard
shortcuts.

> **Status:** early and incomplete. This is a personal hobby project. Expect
> missing features, rough edges, and breaking changes to config format and
> keybindings.

## Preview

<img width="2196" height="1375" alt="image" src="https://github.com/user-attachments/assets/8601e646-eb04-44da-ade2-13107d29e912" />

## Docs

The documentation lives in [`docs/`](docs/), split into tutorials, how-to
guides, reference, and explanation. Start with
[Get started](docs/tutorials/get-started.md).

| Part                                             | What it covers                                      |
| ------------------------------------------------ | --------------------------------------------------- |
| [Tutorials](docs/tutorials/get-started.md)       | Install, first run, and the first keys              |
| [How-to guides](docs/how-to/configure-layout.md) | Layout, theming, keys, settings, recipes, downloads |
| [Reference](docs/reference/config-toml.md)       | `config.toml`, keys, commands, tokens, paths        |
| [Explanation](docs/explanation/why-electron.md)  | Why Electron, configuration, recipes, ad blocking   |

## Install & run

There are no published releases yet. Build from source with Node 24.11.0 or
later and pnpm:

```sh
pnpm install
pnpm dev     # vite dev server + electron, with hot restart/reload
pnpm check   # format + lint + typecheck
pnpm test
```

See [Scripts](internal/scripts.md) for every script, and
[Cut a release](internal/release.md) for releasing. For the deeper architectural
notes, read [`AGENTS.md`](./AGENTS.md) and
[`internal/architecture.md`](internal/architecture.md). Contributor docs live
in [`internal/`](internal/README.md).

When you change behaviour, update the matching page in `docs/`.

## A note on AI

I use AI tools as an assistant while building Kvist, and some of the code in
this repository was generated with their help. This isn't a vibe-coded
project: I review, understand, and take responsibility for everything that
gets merged. AI is a tool in the process, not the author of it.

## License

[MIT](./LICENSE)
