---
title: "Edit settings"
description: "Use the settings page and the setup wizard, and know what they write."
order: 4
---

Kvist has two graphical editors. The setup wizard runs on first launch. The
settings page opens at any time. Both preview changes on the real chrome and
write only when you save.

## Open the settings page

Run:

```text
:settings
```

Kvist opens `kvist://settings` in a tab. If Settings is already open,
both the command and the URL take you to that tab, even if it is dormant.
If Back or Forward would open a second Settings page, Kvist switches to
the existing one and keeps the original tab. If Chromium finishes
opening the second Settings page before Kvist can stop it, Kvist
returns the tab to its previous page and keeps its history when possible.
Returning may take a moment. If Kvist has to reopen the URL without its
history, it warns you.

## Move the tabs to the left

1. In **Layout**, select **Tabs** in the browser map. The map includes hidden
   parts and parts that only appear when needed.
2. Set **Position** to **Left**. The map moves the strip, and the browser
   shows how it looks at full size.
3. Choose **Save** to keep the change or **Revert** to undo all unsaved edits.

You can switch views without losing edits. **Save** and **Revert** apply to
all four views. Leaving or reloading the Settings page discards the preview.

- **Layout** also lets you change order, size and visibility. Only tabs can
  auto-hide. Select **URL bar** to show the address in the tab strip when
  the bar floats.
- **Appearance** controls the recipe, colorscheme, light or dark appearance,
  and density. Search for a theme token to see its current value, even in a
  closed group. Clear its override to use the recipe, colorscheme and your CSS.
- **Keys** lets you choose an input mode and look up a command or shortcut.
  Each binding shows its key table and source. Conflicts appear in the list.
- **Search** sets the search URL. Include `{q}` where the query belongs.
  The example shows the resulting URL without sending a search.

After pressing **Save**, keep Settings open until Kvist confirms the result.
Leaving early can cancel the save. If Kvist has already started writing, the
save can still finish. Once Kvist accepts the save request, it reports the
result in the browser’s message area even if you leave Settings.

## Know what a save writes

**Save** patches `config.toml`. It changes only the fields that differ from the
file:

- setup fields, such as `recipe`, `colorscheme`, `search`, and
  `input.mode`
- each changed field in a `[layout.<element>]` table: `region`, `order`,
  `size`, `visible`, and `autohide`

It also writes theme-token overrides to `config.css`, inside the managed block:

```css
/* kvist:settings:start */
:root {
  --kv-density: 0.85;
  --kv-color-accent: #ff8800;
}
/* kvist:settings:end */
```

Kvist removes the old block and appends the new one at the end of the file.
Your own rules are kept byte for byte, but a later `:root` rule wins over an
earlier one. So a managed token can beat a declaration above it. A token set to
blank is removed from the block, and no block remains when every override is
blank.

Density is stored as `--kv-density`: `0.85` for compact, `1` for normal, and
`1.2` for comfortable. The first-run wizard writes nothing for normal. A
settings save, or a reopened wizard, writes `1` when you switch to normal.

## The setup wizard

The wizard runs on a first launch. A first launch means no `config.toml` and no
Kvist database. An upgrade never shows the wizard, because the database
exists.

The wizard writes a new `config.toml` with only the choices that differ from
the chosen recipe. That keeps a later `:recipe` able to change everything else.
The one exception is `search`: a recipe cannot set it, so it is compared with
Kvist's default engine instead.
It writes `config.css` only when you pick a density other than normal and the
file does not exist yet.

Skip writes `modern` alone, so you get the keys of a usual browser.

To open the wizard again with your current choices:

```text
:setup
```

A reopened wizard patches the fields you change and keeps every other byte.
When you change the recipe, it recalculates colorscheme, appearance, and the
URL bar and tab regions. That can remove an override that matches the new
recipe, so a later recipe change may change the colorscheme again. It edits the
managed `config.css` block rather than replacing the file. A settings save does
the same when you change the recipe there.

## Why the page refuses a change

The page checks what it is sent and refuses:

- A layout region the element does not support. For example, the URL bar
  cannot go left.
- `autohide` on an element other than tabs.
- A theme token Kvist does not define, or the same token twice.
- A search URL without a `{q}` placeholder.

The page also refuses to save while a setup preview is active. Finish or cancel
the wizard first. Only the Settings tab can send changes. Other web pages
and duplicate Settings pages cannot make changes.

## Limits

- The settings page edits the same files you can edit by hand. It covers the
  fields the two editors show, not every key. `homepage`, `adblock`, `adblock-cosmetics`,
  `[tabs] focus-page`, `[downloads] dir`, `[newtab]`, and `[keys]` still need
  `config.toml`.
- Key bindings are shown, not edited. Rebind keys in `config.toml`; see
  [Rebind keys](rebind-keys.md).
- The page runs in its own tab at `kvist://settings`. A web page cannot reach
  it.
