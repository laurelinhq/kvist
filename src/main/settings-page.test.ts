import { expect, test } from "vite-plus/test";
import { DEFAULT_CONFIG, DEFAULT_SETTINGS } from "../shared/config";
import type { Placement } from "../shared/layout";
import {
  SETTINGS_GENERATION_HEADER,
  isFromSettingsPage,
  renderSettingsFiles,
  stampSettingsFrame,
} from "./settings-page";

test("settings render layout and token changes without losing unrelated config", () => {
  const base = {
    ...DEFAULT_CONFIG,
    css: "/* mine */\n",
    settings: {
      ...DEFAULT_SETTINGS,
      layout: {
        ...DEFAULT_SETTINGS.layout,
        tabs: { ...DEFAULT_SETTINGS.layout.tabs, size: "30ch" },
      },
    },
  };

  const draft = {
    setup: {
      recipe: "tui",
      colorscheme: undefined,
      appearance: undefined,
      inputMode: "vim" as const,
      omnibox: "top" as const,
      tabs: "left" as const,
      density: "compact" as const,
      searchUrl: DEFAULT_SETTINGS.searchUrl,
    },
    layout: {
      tabs: {
        ...DEFAULT_SETTINGS.layout.tabs,
        region: "left" as const,
        size: "30ch",
      },
      omnibox: { ...DEFAULT_SETTINGS.layout.omnibox, size: null },
      bookmarks: { ...DEFAULT_SETTINGS.layout.bookmarks, size: null },
      downloads: { ...DEFAULT_SETTINGS.layout.downloads, size: null },
      status: { ...DEFAULT_SETTINGS.layout.status, size: null },
      find: { ...DEFAULT_SETTINGS.layout.find, size: null },
      completion: { ...DEFAULT_SETTINGS.layout.completion, size: null },
    },
    tokenOverrides: [{ name: "--kv-density", group: "metrics" as const, override: "0.85" }],
  };

  const files = renderSettingsFiles(
    { toml: "# mine\nadblock = false\n[layout.tabs]\nsize = '30ch'\n", css: base.css },
    base,
    draft,
    {
      id: "tui",
      name: "TUI",
      description: "",
      colorscheme: undefined,
      appearance: undefined,
      inputMode: "vim",
      omnibox: "top",
      tabs: "top",
    },
  );

  expect(files.toml).toContain("# mine\nadblock = false");
  expect(files.toml).toContain("[layout.tabs]");
  expect(files.toml).toContain('region = "left"');
  expect(files.toml).toContain("size = '30ch'");
  expect(files.css).toContain("--kv-density: 0.85;");
  expect(files.css).toContain("/* mine */");

  const resized = renderSettingsFiles(
    { toml: "# mine\nadblock = false\n[layout.tabs]\nsize = '30ch'\n", css: base.css },
    base,
    { ...draft, layout: { ...draft.layout, tabs: { ...draft.layout.tabs, size: "40ch" } } },
    {
      id: "tui",
      name: "TUI",
      description: "",
      colorscheme: undefined,
      appearance: undefined,
      inputMode: "vim",
      omnibox: "top",
      tabs: "top",
    },
  );

  expect(resized.toml).toContain("# mine\nadblock = false");
  expect(resized.toml).toContain('size = "40ch"');
});

test("settings write address-in-tabs to the omnibox table only when it changes", () => {
  const recipe = {
    id: "tui",
    name: "TUI",
    description: "",
    colorscheme: undefined,
    appearance: undefined,
    inputMode: "vim" as const,
    omnibox: "top" as const,
    tabs: "top" as const,
  };

  const floating = { ...DEFAULT_SETTINGS.layout.omnibox, region: "floating" as const };

  const base = {
    ...DEFAULT_CONFIG,
    recipe: { name: "tui", css: "" },
    settings: {
      ...DEFAULT_SETTINGS,
      recipe: "tui",
      inputMode: "vim" as const,
      keymap: { name: "vim", bindings: [] },
      layout: { ...DEFAULT_SETTINGS.layout, omnibox: floating },
    },
  };

  const placement = (p: Placement) => ({ ...p, size: null });

  const draft = (addressInTabs: boolean) => ({
    setup: {
      recipe: "tui",
      colorscheme: undefined,
      appearance: undefined,
      inputMode: "vim" as const,
      omnibox: "floating" as const,
      tabs: "top" as const,
      density: "normal" as const,
      searchUrl: DEFAULT_SETTINGS.searchUrl,
    },
    layout: {
      tabs: placement(DEFAULT_SETTINGS.layout.tabs),
      omnibox: { ...floating, size: null, addressInTabs },
      bookmarks: placement(DEFAULT_SETTINGS.layout.bookmarks),
      downloads: placement(DEFAULT_SETTINGS.layout.downloads),
      status: placement(DEFAULT_SETTINGS.layout.status),
      find: placement(DEFAULT_SETTINGS.layout.find),
      completion: placement(DEFAULT_SETTINGS.layout.completion),
    },
    tokenOverrides: [],
  });

  const source = { toml: "# mine\n[layout.omnibox]\nregion = 'floating'\n", css: "" };
  const on = renderSettingsFiles(source, base, draft(true), recipe);

  expect(on.toml).toBe("# mine\n[layout.omnibox]\nregion = 'floating'\naddress-in-tabs = true\n");
  expect(renderSettingsFiles(source, base, draft(false), recipe).toml).toBe(source.toml);
});

test("only a stamp for the current Settings document is accepted", () => {
  const request = new Request("kvist://settings/state", {
    headers: { [SETTINGS_GENERATION_HEADER]: "3" },
  });

  expect(isFromSettingsPage(request, 3)).toBe(true);
  expect(isFromSettingsPage(request, 4)).toBe(false);
  expect(
    isFromSettingsPage(
      new Request(request.url, {
        headers: { origin: "kvist://settings", "sec-fetch-site": "same-origin" },
      }),
      3,
    ),
  ).toBe(false);
});

test("only the owner's Settings-origin main frame can receive the stamp", () => {
  const owner = { origin: "kvist://settings" };
  const duplicate = { origin: owner.origin };
  const other = { origin: "https://example.com" };
  const headers = { "X-Kvist-Settings-Generation": "99", accept: "application/json" };

  expect(stampSettingsFrame(headers, owner, owner, 3)).toEqual({
    accept: "application/json",
    [SETTINGS_GENERATION_HEADER]: "3",
  });
  const untrusted = { accept: "application/json" };

  expect(stampSettingsFrame(headers, duplicate, owner, 3)).toEqual(untrusted);
  expect(stampSettingsFrame(headers, owner, undefined, 3)).toEqual(untrusted);
  expect(stampSettingsFrame(headers, other, other, 3)).toEqual(untrusted);
});
