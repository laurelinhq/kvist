---
title: "Get started"
description: "Install Kvist, finish the setup wizard, and use the first keys."
order: 1
---

Download Kvist, set it up, and learn the keys you'll use first.

## Step 1: Download and install Kvist

Open [GitHub Releases](https://github.com/laurelinhq/kvist/releases) and choose
an asset for your operating system and processor. The examples below use
version `0.0.1`. You don't need Node or a package manager to use the Mac or
Windows installer or the Linux AppImage.

### macOS (Apple silicon or Intel)

Kvist requires macOS 13 Ventura or later. To check your processor, choose
Apple menu → About This Mac. If it says **Chip**, choose Apple silicon; if it
shows an Intel **Processor**, choose Intel.

- **Apple silicon:** `Kvist-0.0.1-mac-arm64.dmg`
- **Intel:** `Kvist-0.0.1-mac-x64.dmg`

Open the DMG and drag Kvist into Applications. Then open Kvist from
Applications. The app is ad hoc signed, not Developer ID signed or notarized.

If macOS says it can't verify the developer, confirm that you downloaded Kvist
from the official GitHub release and trust the download. Then open **System
Settings → Privacy & Security** and, if offered, choose **Open Anyway** for
Kvist. Leave Gatekeeper enabled.

### Windows (x64)

Kvist requires Windows 10 or later on an x64 processor. Download
`Kvist-0.0.1-win-x64.exe`, open the installer, follow its prompts, and open
Kvist from the Start menu. The installer is unsigned, so Microsoft Defender
SmartScreen may show a warning.

If SmartScreen says it prevented an unrecognized app from starting, confirm
that you downloaded Kvist from the official GitHub release and trust the
download. Select **More info**, then **Run anyway** if offered. Leave
SmartScreen enabled.

### Linux (x86-64 AppImage)

Download `Kvist-0.0.1-linux-x86_64.AppImage` to an x86-64 desktop. It requires
FUSE 2 support; if your system is missing it, see your distribution's
instructions for installing FUSE 2, or use one of the packages below.

In a terminal, from the directory containing the download, make the file
executable and run it:

```sh
chmod +x Kvist-0.0.1-linux-x86_64.AppImage
./Kvist-0.0.1-linux-x86_64.AppImage
```

## Package managers

On x86-64 Linux, you can install a downloaded package instead of using the
AppImage. Download the file for your distribution from
[GitHub Releases](https://github.com/laurelinhq/kvist/releases), then run the
matching command from the directory containing the file. If you downloaded
another version, use its filename instead.

**Debian or Ubuntu (amd64):** download `Kvist-0.0.1-linux-amd64.deb` and run:

```sh
sudo apt install ./Kvist-0.0.1-linux-amd64.deb
```

**Fedora (x86_64):** download `Kvist-0.0.1-linux-x86_64.rpm` and run:

```sh
sudo dnf install ./Kvist-0.0.1-linux-x86_64.rpm
```

These commands install local files. They don't add a package repository or
set up automatic updates. To update Kvist, download the newer package and
install it the same way. After installing, open Kvist from your app launcher.

To build from source instead, see
[Development in the Kvist README](https://github.com/laurelinhq/kvist#development).

## Step 2: Answer the setup wizard

On first launch, Kvist shows the setup wizard over the first page.

The wizard asks six questions, then shows a Ready step:

1. **Pick a look.** A recipe sets the shape and style. `modern` uses the
   shortcuts of a usual browser. `tui` is the classic terminal look.
2. **Colours.** Pick a colorscheme and light, dark, or system appearance.
3. **How do you drive it?** Pick `Standard` for the shortcuts every other
   browser uses, or `Vim` for modal keys.
4. **Where does the URL bar go?** Top, bottom, a command palette that
   floats over the page, or in the tab strip, before the tabs.
5. **Tabs and spacing.** Pick the edge for tabs, and compact, normal, or
   comfortable density.
6. **Search engine.** Pick the engine for text typed in the URL bar.

Press Enter to move on. Press Escape to go back. Your answers are kept when
you go back. The chrome around the wizard shows each choice as you make it.

Finish writes `config.toml`. Skip writes `modern` alone, so you get the keys
of a usual browser. Neither replaces a file that already exists.

## Step 3: Move around

These are the standard keys. `Mod` is Cmd on macOS and Ctrl elsewhere.

| Key                         | Action                     |
| --------------------------- | -------------------------- |
| `Mod+T`                     | Open a new tab             |
| `Mod+L`                     | Type in the URL bar        |
| `Mod+W`                     | Close the active tab       |
| `Mod+Shift+T`               | Reopen the last closed tab |
| `Ctrl+Tab`                  | Go to the next tab         |
| `Ctrl+Shift+Tab`            | Go to the previous tab     |
| `Mod+[` / `Mod+]`           | Back / forward             |
| `Mod+F`                     | Find text on the page      |
| `Mod+G` / `Mod+Shift+G`     | Next / previous match      |
| `Mod+D`                     | Bookmark the page          |
| `Mod+Shift+O`               | Open the bookmarks panel   |
| `Mod+Shift+P`               | Open the command line      |
| `Mod+=` / `Mod+-` / `Mod+0` | Zoom in / out / reset      |

Type a URL or a search in the URL bar and press Enter. To run a command, press
`Mod+Shift+P` and type its name, for example `tabnew` or `bookmarks`.

Press `Mod+D` to bookmark a page. Press `Mod+Shift+O` to open the bookmarks
panel, then type to filter it.

Vim mode adds link hints and single-key scrolling. If you picked Vim in the setup wizard,
see [Keybindings](../reference/keybindings.md#vim-mode) for its keys.

## Step 4: Change the look live

Commands change the look without a restart. Open the command line with
`Mod+Shift+P`, then run:

```text
recipe neobrutalism
colorscheme violet
appearance light
```

Run `recipe` with no argument to see the current recipe. The same works for
`colorscheme` and `appearance`. Each command writes its own line in
`config.toml` and leaves the rest of the file alone.

For everything else, run `settings` from the command line:

```text
settings
```

Change the layout, the theme tokens, or a setup choice. The chrome previews
each change before you save. Press Save to write the files, or Revert to throw
the changes away.

## Step 5: Find your files

Kvist reads this directory:

```text
~/.config/kvist/
  config.toml      behaviour, layout, and keys
  config.css       the look
  colorschemes/    your palettes
  keymaps/         your key presets
  recipes/         your looks
  styles/          per-site CSS for web pages
```

Kvist reloads the files when you save them. A broken file keeps the last
config that parsed, so you can fix the mistake without losing your setup.

See [File locations](../reference/file-locations.md) for every path, including
the data directory.

## Next steps

- Change the layout: [Configure the layout](../how-to/configure-layout.md).
- Change the colours and type: [Theme the chrome](../how-to/theme-the-chrome.md).
- Move the keys: [Rebind keys](../how-to/rebind-keys.md).
- Look up a key or command: [Keybindings](../reference/keybindings.md) and
  [Commands](../reference/commands.md).
