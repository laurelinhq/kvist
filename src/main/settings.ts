import { Result, Schema } from "effect";
import { Toml } from "effect/encoding";
import {
  DEFAULT_RECIPE,
  DEFAULT_SETTINGS,
  type NewtabLink,
  type Problem,
  type Settings,
} from "../shared/config";
import { AdblockCosmetics, Appearance, RecipeName } from "../shared/schema/config";
import {
  ELEMENT_IDS,
  type ElementId,
  type Layout,
  type OmniboxPlacement,
  type Placement,
  REGIONS,
  SUPPORT,
} from "../shared/layout";
import { ElementId as ElementIdSchema, Region } from "../shared/schema/layout";
import { buildKeymap } from "./features/vim/keymap";
import { builtInKeymap, type KeymapPreset, resolveKeymap } from "./keymaps";
import { quoted, read, reportUnknownKeys, section, type Table } from "./toml-fields";

/**
 * What one parse produced: the settings to use, and everything wrong with the
 * file. Parsing never logs and never throws — a config is hand-edited and
 * hot-reloaded, so half of it being wrong must still leave a usable browser.
 */
export interface ParsedSettings {
  settings: Settings;
  problems: Problem[];
}

const TAB_UNITS = new Map([
  ["s", 1000],
  ["m", 60_000],
  ["h", 3_600_000],
]);

function tabDelay(
  value: unknown,
  field: string,
  fallback: number | null,
  problems: Problem[],
): number | null {
  if (value === undefined) return fallback;

  if (value === "off") return null;

  if (Schema.is(Schema.String)(value) && /^[1-9]\d*[smh]$/.test(value)) {
    const ms = Number(value.slice(0, -1)) * TAB_UNITS.get(value.slice(-1))!;

    if (Number.isSafeInteger(ms)) return ms;
  }

  problems.push({ field, reason: "expected off or a positive duration such as 30m" });

  return fallback;
}

const Link = Schema.Struct({ name: Schema.String, url: Schema.String });

/**
 * All-or-nothing: one malformed entry falls back to the base list rather than
 * silently dropping a link the user can still see in their file.
 */
function parseLinks(
  value: unknown,
  fallback: ReadonlyArray<NewtabLink>,
  problems: Problem[],
): ReadonlyArray<NewtabLink> {
  if (value === undefined) return fallback;

  if (!Array.isArray(value)) {
    problems.push({ field: "newtab.links", reason: "not a list of { name, url } tables" });

    return fallback;
  }

  const links = read(
    value,
    "newtab.links",
    Schema.Array(Link),
    "an entry is missing a name or a url",
    undefined,
    problems,
  );

  return links === undefined ? fallback : links.map(({ name, url }) => ({ name, url }));
}

// Intl only accepts IANA names; "UTC±n" is handled by the clock itself.
const UTC_RX = /^UTC\s*([+-])\s*(\d+)$/i;

function isTimezone(name: string): boolean {
  if (UTC_RX.test(name)) return true;

  try {
    new Intl.DateTimeFormat("en", { timeZone: name });

    return true;
  } catch {
    return false;
  }
}

function parseTimezone(
  value: unknown,
  fallback: string | undefined,
  problems: Problem[],
): string | undefined {
  const named = read(value, "newtab.timezone", Schema.String, "not a string", undefined, problems);

  if (named === undefined) return fallback;
  const timezone = named.trim();

  if (isTimezone(timezone)) return timezone;
  problems.push({ field: "newtab.timezone", reason: `not a timezone: "${timezone}"` });

  return fallback;
}

/** A search URL template is only useful with somewhere to put the query. */
export const SearchTemplate = Schema.String.check(
  Schema.makeFilter((template: string) => template.includes("{q}")),
);

function parseSearchUrl(value: unknown, fallback: string, problems: Problem[]): string {
  if (value !== undefined && !Schema.is(Schema.String)(value)) {
    problems.push({ field: "search", reason: "not a string" });

    return fallback;
  }

  return read(value, "search", SearchTemplate, 'no "{q}" placeholder', fallback, problems);
}

const CssLength = Schema.String.check(
  Schema.makeFilter((size: string) => /^\d+(\.\d+)?(px|ch|em|rem|%|vw|vh)$/.test(size.trim())),
);

const PLACEMENT_KEYS: ReadonlyArray<string> = ["region", "order", "size", "visible", "autohide"];

const OMNIBOX_KEYS: ReadonlyArray<string> = [...PLACEMENT_KEYS, "address-in-tabs"];

/** `[input] mode`: a preset's name, resolved once the user's presets are known. */
export function parseKeymapName(value: unknown, fallback: string, problems: Problem[]): string {
  const table = section(value, "input", problems);

  reportUnknownKeys(table, "input", ["mode"], problems);

  if (table.mode !== undefined && !Schema.is(Schema.String)(table.mode)) {
    problems.push({ field: "input.mode", reason: "not a string" });

    return fallback;
  }

  return read(
    table.mode,
    "input.mode",
    RecipeName,
    'not a keymap name: lowercase letters, digits and "-"',
    fallback,
    problems,
  );
}

function parseRegion(id: ElementId, value: unknown, fallback: Region, problems: Problem[]): Region {
  const field = `layout.${id}.region`;
  const { regions } = SUPPORT[id];
  const named = read(value, field, Region, `not one of ${quoted(REGIONS)}`, fallback, problems);

  if (regions.includes(named)) return named;
  problems.push({
    field,
    reason: `"${named}" is not supported for ${id} yet; use ${quoted(regions)}`,
  });

  return fallback;
}

function parseAutohide(
  id: ElementId,
  value: unknown,
  fallback: boolean,
  problems: Problem[],
): boolean {
  const field = `layout.${id}.autohide`;
  const autohide = read(value, field, Schema.Boolean, "not true or false", fallback, problems);

  if (!autohide || SUPPORT[id].autohide) return autohide;
  problems.push({ field, reason: `${id} cannot auto-hide` });

  return fallback;
}

function parsePlacement(
  id: ElementId,
  table: Table,
  fallback: Placement,
  problems: Problem[],
): Placement {
  const field = `layout.${id}`;
  const region = parseRegion(id, table.region, fallback.region, problems);

  const order = read(
    table.order,
    `${field}.order`,
    Schema.Int,
    "not a whole number",
    fallback.order,
    problems,
  );

  const size = read(
    table.size,
    `${field}.size`,
    CssLength,
    'not a CSS length like "30ch" or "240px"',
    fallback.size,
    problems,
  );

  const visible = read(
    table.visible,
    `${field}.visible`,
    Schema.Boolean,
    "not true or false",
    fallback.visible,
    problems,
  );

  return {
    region,
    order,
    size: size?.trim(),
    visible,
    autohide: parseAutohide(id, table.autohide, fallback.autohide, problems),
  };
}

function parseOmnibox(
  value: unknown,
  fallback: OmniboxPlacement,
  problems: Problem[],
): OmniboxPlacement {
  const table = section(value, "layout.omnibox", problems);

  reportUnknownKeys(table, "layout.omnibox", OMNIBOX_KEYS, problems);

  const addressInTabs = read(
    table["address-in-tabs"],
    "layout.omnibox.address-in-tabs",
    Schema.Boolean,
    "not true or false",
    fallback.addressInTabs,
    problems,
  );

  return { ...parsePlacement("omnibox", table, fallback, problems), addressInTabs };
}

/** `[layout]`, field by field over `base`: a table that sets only `size` keeps the base's region. */
export function parseLayout(value: unknown, base: Layout, problems: Problem[]): Layout {
  const table = section(value, "layout", problems);
  const isElement = Schema.is(ElementIdSchema);

  for (const key of Object.keys(table)) {
    if (!isElement(key)) {
      problems.push({
        field: `layout.${key}`,
        reason: `not a layout element; expected ${quoted(ELEMENT_IDS)}`,
      });
    }
  }

  const placement = (id: ElementId): Placement => {
    const field = `layout.${id}`;
    const element = section(table[id], field, problems);

    reportUnknownKeys(element, field, PLACEMENT_KEYS, problems);

    return parsePlacement(id, element, base[id], problems);
  };

  return {
    tabs: placement("tabs"),
    omnibox: parseOmnibox(table.omnibox, base.omnibox, problems),
    bookmarks: placement("bookmarks"),
    downloads: placement("downloads"),
    status: placement("status"),
    find: placement("find"),
    completion: placement("completion"),
  };
}

/**
 * The recipe config.toml names. Read on its own, ahead of `parseSettings`,
 * because the recipe supplies the base those settings are parsed over. A
 * file that does not parse keeps `previous`; `parseSettings` reports why.
 */
export function readRecipeName(source: string, previous: string): ParsedRecipeName {
  if (source.trim() === "") return { name: DEFAULT_RECIPE, problems: [] };

  const parsed = Toml.parse(source);

  if (Result.isFailure(parsed)) return { name: previous, problems: [] };
  const problems: Problem[] = [];

  const name = read(
    parsed.success.recipe,
    "recipe",
    RecipeName,
    'not a recipe name: lowercase letters, digits and "-"',
    DEFAULT_RECIPE,
    problems,
  );

  return { name, problems };
}

export interface ParsedRecipeName {
  name: string;
  problems: Problem[];
}

type Colors = Pick<Settings, "colorscheme" | "appearance">;

/** Top-level `colorscheme` and `appearance`, read the same way in config.toml and a recipe. */
export function parseColors(root: Table, base: Colors, problems: Problem[]): Colors {
  return {
    colorscheme: read(
      root.colorscheme,
      "colorscheme",
      RecipeName,
      'not a colorscheme name: lowercase letters, digits and "-"',
      base.colorscheme,
      problems,
    ),
    appearance: read(
      root.appearance,
      "appearance",
      Appearance,
      `not one of ${quoted(Appearance.literals)}`,
      base.appearance,
      problems,
    ),
  };
}

/** Whether config.toml itself names this colorscheme, rather than leaving the recipe's. */
export function namesColorscheme(source: string, name: string | undefined): boolean {
  if (name === undefined || source.trim() === "") return false;
  const parsed = Toml.parse(source);

  return Result.isSuccess(parsed) && parsed.success.colorscheme === name;
}

/** The preset `[input] mode` names, with `[keys]` over it. */
function parseKeys(
  root: Table,
  base: Settings,
  keymaps: ReadonlyMap<string, KeymapPreset>,
  platform: NodeJS.Platform,
  problems: Problem[],
): Pick<Settings, "inputMode" | "keymap"> {
  const name = parseKeymapName(root.input, base.keymap.name, problems);
  const { preset, problems: unresolved } = resolveKeymap(name, base.keymap.name, keymaps);
  const built = buildKeymap(preset.engine, [...preset.layers, { keys: root.keys }], platform);

  problems.push(...unresolved, ...built.problems);

  return {
    inputMode: preset.engine,
    keymap: { name: preset.name, bindings: built.bindings, conflicts: built.conflicts },
  };
}

/** DEFAULT_SETTINGS with the standard preset's keys, which only main can build. */
export const BASE_SETTINGS: Settings = { ...DEFAULT_SETTINGS, keymap: builtInKeymap("standard") };

export interface SettingsOptions {
  /** The user's presets, by name. */
  readonly keymaps?: ReadonlyMap<string, KeymapPreset>;
  readonly platform?: NodeJS.Platform;
}

/**
 * Reads config.toml over `base`, the defaults with the recipe's applied.
 * Pure: the previous settings come in as an argument, so a syntax error
 * mid-edit can keep them without anything holding state between calls.
 */
export function parseSettings(
  source: string,
  previous: Settings = BASE_SETTINGS,
  base: Settings = BASE_SETTINGS,
  { keymaps = new Map(), platform = process.platform }: SettingsOptions = {},
): ParsedSettings {
  const parsed = source.trim() === "" ? Result.succeed<Table>({}) : Toml.parse(source);

  // A save mid-edit shouldn't throw away the user's whole layout, so the last
  // settings that parsed stand rather than reverting to the defaults.
  if (Result.isFailure(parsed)) {
    return {
      settings: previous,
      problems: [{ field: "config.toml", reason: parsed.failure.message }],
    };
  }

  const problems: Problem[] = [];
  const root = parsed.success;
  const tabs = section(root.tabs, "tabs", problems);
  const newtab = section(root.newtab, "newtab", problems);
  const downloads = section(root.downloads, "downloads", problems);
  const string = Schema.String;
  const boolean = Schema.Boolean;

  if (tabs.orientation !== undefined) {
    problems.push({
      field: "tabs.orientation",
      reason: 'removed; use [layout.tabs] region = "left" (or "top", "bottom", "right")',
    });
  }

  const settings: Settings = {
    // Already resolved: `readRecipeName` reported a bad name, and an unknown one falls back.
    recipe: base.recipe,
    ...parseColors(root, base, problems),
    homepage: read(root.homepage, "homepage", string, "not a string", base.homepage, problems),
    searchUrl: parseSearchUrl(root.search, base.searchUrl, problems),
    newtabLinks: parseLinks(newtab.links, base.newtabLinks, problems),
    newtabTimezone: parseTimezone(newtab.timezone, base.newtabTimezone, problems),
    adblock: read(root.adblock, "adblock", boolean, "not true or false", base.adblock, problems),
    adblockCosmetics: read(
      root["adblock-cosmetics"],
      "adblock-cosmetics",
      AdblockCosmetics,
      `not one of ${quoted(AdblockCosmetics.literals)}`,
      base.adblockCosmetics,
      problems,
    ),
    layout: parseLayout(root.layout, base.layout, problems),
    tabTimers: {
      unloadAfter: tabDelay(
        tabs["unload-after"],
        "tabs.unload-after",
        base.tabTimers.unloadAfter,
        problems,
      ),
      freezeAfter: tabDelay(
        tabs["freeze-after"],
        "tabs.freeze-after",
        base.tabTimers.freezeAfter,
        problems,
      ),
      pressure: read(
        tabs["unload-on-memory-pressure"],
        "tabs.unload-on-memory-pressure",
        boolean,
        "not true or false",
        base.tabTimers.pressure,
        problems,
      ),
    },
    tabRestore: read(
      tabs.restore,
      "tabs.restore",
      Schema.Literals(["lazy", "eager"]),
      "expected lazy or eager",
      base.tabRestore,
      problems,
    ),
    tabFocusPage: read(
      tabs["focus-page"],
      "tabs.focus-page",
      boolean,
      "not true or false",
      base.tabFocusPage,
      problems,
    ),
    ...parseKeys(root, base, keymaps, platform, problems),
    // Undefined falls back to the XDG download directory; `downloads.ts` resolves it.
    downloadDir: read(
      downloads.dir,
      "downloads.dir",
      string,
      "not a string",
      base.downloadDir,
      problems,
    ),
  };

  return { settings, problems };
}
