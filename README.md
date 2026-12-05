# Kvist

A hackable, TUI-styled, vim-modal browser: Electron and Chromium underneath,
Svelte 5 chrome on top, retheme it from a plain-text config file.

Kvist borrows two things from other projects: the [textfox](https://github.com/adriankarlen/textfox)
look (minimal, no chrome chrome, theme from a config file) and a
[Vimium](https://vimium.github.io/)-style interaction model (normal, insert,
and command modes, keyboard-first navigation).

> [!IMPORTANT]
> **Status:** early and incomplete. This is a personal hobby project. Expect
> missing features, rough edges, and breaking changes to config format and
> keybindings.

## Preview

<img width="2196" height="1375" alt="image" src="https://github.com/user-attachments/assets/8601e646-eb04-44da-ade2-13107d29e912" />

## Docs

The full documentation lives in [`docs/guide/`](docs/guide/), and is
published on the Kvist website (address to follow).

| Page                                         | What it covers                                         |
| -------------------------------------------- | ------------------------------------------------------ |
| [Introduction](docs/guide/index.md)          | Why Electron, who it is for, features, roadmap         |
| [Install & run](docs/guide/install.md)       | Build from source, scripts, releasing, source layout   |
| [Keybindings](docs/guide/keybindings.md)     | Vim and standard keys, commands, modes, rebinding      |
| [Configuration](docs/guide/configuration.md) | `config.toml`, first run, layout, downloads, bookmarks |
| [Ad blocking](docs/guide/ad-blocking.md)     | Built-in ad and tracker blocking                       |
| [Theming](docs/guide/theming.md)             | `config.css`, theme tokens, icons                      |
| [Recipes](docs/guide/recipes.md)             | `modern`, `neobrutalism`, `tui`, and your own          |
| [Colorschemes](docs/guide/colorschemes.md)   | Palettes in light and dark                             |
| [User styles](docs/guide/user-styles.md)     | Per-site CSS, Stylus-style                             |

## Install & run

There are no published releases yet. Build from source with Node and pnpm,
pinned via `.node-version`:

```sh
pnpm install
pnpm dev     # vite dev server + electron, with hot restart/reload
pnpm check   # format + lint + typecheck
pnpm test
```

See [Install & run](docs/guide/install.md) for every script, releasing, and
the source layout. For the deeper architectural notes, read
[`AGENTS.md`](./AGENTS.md) and [`docs/architecture.md`](docs/architecture.md).

When you change behaviour, update the matching page in `docs/guide/`.

## A note on AI

I use AI tools as an assistant while building Kvist, and some of the code in
this repository was generated with their help. This isn't a vibe-coded
project: I review, understand, and take responsibility for everything that
gets merged. AI is a tool in the process, not the author of it.

## License

[MIT](./LICENSE)
