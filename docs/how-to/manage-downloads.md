---
title: "Manage downloads"
description: "Choose where files go, read the panel, and cancel or clear transfers."
order: 9
---

Kvist saves downloads without a dialog. It picks a new name when a file already
exists at the moment it chooses the save path. A file created after that check
can be overwritten.

## Choose the directory

Set `[downloads] dir` in `config.toml`:

```toml
[downloads]
dir = "~/downloads"
```

A leading `~` or `~/` expands to your home directory.

Without this setting, Kvist uses the first of these that is set:

1. `$XDG_DOWNLOAD_DIR`.
2. Electron's download path. On Linux this reads `user-dirs.dirs`.
3. `~/Downloads`, if the answer above is the home directory itself.

The last rule exists because Chromium answers `$HOME` when no download
directory is configured, and a browser should not drop files loose in your
home.

## Read the file name

If a file with the same name exists, Kvist counts up: `name-1.ext`,
`name-2.ext`, and so on. The number goes before the last extension, so
`archive.tar.gz` becomes `archive.tar-1.gz`.

## Use the panel

The downloads panel appears while a transfer runs. It stays for five seconds
after the last transfer settles, so a fast download still shows where it went.

Each live row shows a bar, a percentage, the bytes received of the total, the
rate, and an estimate of the time left. A state colour marks the row: moving,
paused, done, or failed. Each live row has an `x` button that cancels it.

Run `:downloads` to keep the panel open. Run it again to let it go. This does
not hide a panel that a live transfer or the five-second linger is holding up.

## Clear and cancel

| Command               | What it does                                                 |
| --------------------- | ------------------------------------------------------------ |
| `:downloads`          | Pin the panel open, or unpin it.                             |
| `:downloads.clear`    | Forget the downloads that have stopped. Live transfers stay. |
| `:downloads.cancel`   | Stop the newest transfer still moving.                       |
| `:downloads.cancel 2` | Stop the second row as the panel shows it.                   |

The panel shows no ids, so a row position is the only way to point at one. A
position that is not a positive whole number does nothing.

## Hide the panel

```toml
[layout.downloads]
visible = false
```

While hidden, the panel does not appear on its own. `:downloads` still shows it
when you ask. See [Configure the layout](configure-layout.md).

## See also

- [File locations](../reference/file-locations.md): where downloads and the
  database live.
