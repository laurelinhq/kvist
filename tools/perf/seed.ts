// Prepares and checks test data in an agent profile before Kvist starts.
import { Result, Schema } from "effect";
import type { BrowserState } from "../../src/shared/schema/browser.ts";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { random } from "./sites.ts";

/** Where Kvist keeps its data inside an agent profile (`src/main/paths.ts`). */
export const dataDirOf = (profile: string): string => join(profile, "data", "kvist");

export const databaseOf = (profile: string): string => join(dataDirOf(profile), "kvist.sqlite");

const ENGINE_FILE = "adblocker-engine.bin";

export const engineOf = (profile: string): string => join(dataDirOf(profile), ENGINE_FILE);

/** Writes the pinned engine as a fresh cache file so Kvist does not refetch the lists. */
export function seedEngine(bytes: Uint8Array, profile: string): void {
  const target = engineOf(profile);

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
}

const SavedTabs = Schema.Struct({
  tabs_json: Schema.fromJsonString(
    Schema.Array(
      Schema.Union([Schema.NonEmptyString, Schema.Struct({ url: Schema.NonEmptyString })]),
    ),
  ),
  active_index: Schema.Int,
});

/** Checks the close-time snapshot after Kvist exits and before the replacement starts. */
export function verifySavedTabs(profile: string, browser: BrowserState): void {
  const database = new DatabaseSync(databaseOf(profile), { readOnly: true });

  try {
    const row = database.prepare("SELECT tabs_json, active_index FROM session WHERE id = 1").get();
    const saved = Schema.decodeUnknownResult(SavedTabs)(row);

    if (Result.isFailure(saved)) throw new Error("Kvist did not save a valid tab list on quit");
    const { tabs_json: tabs, active_index: selected } = saved.success;
    const urls = tabs.map((tab) => (typeof tab === "string" ? tab : tab.url));

    const active =
      browser.activeId === null ? 0 : browser.tabs.findIndex((tab) => tab.id === browser.activeId);

    if (
      urls.length !== browser.tabs.length ||
      selected !== active ||
      browser.tabs.some((tab, index) => tab.url !== urls[index])
    ) {
      throw new Error("Kvist's saved session does not match the tabs open before quit");
    }
  } finally {
    database.close();
  }
}

const HOSTS = [
  "example.org",
  "docs.example.com",
  "news.example.net",
  "wiki.example.org",
  "shop.example.com",
  "forum.example.net",
  "blog.example.io",
  "mail.example.com",
];

const PATH_WORDS = "guide release notes issue pull api reference install config theme".split(" ");

/**
 * Adds `rows` history rows. The schema must already exist: launch Kvist once
 * in the profile so its migrations run, then seed.
 */
export function seedHistory(profile: string, rows: number): void {
  const path = databaseOf(profile);

  if (!existsSync(path)) throw new Error(`no database at ${path}; launch once first`);
  const database = new DatabaseSync(path);
  const next = random(23);
  const start = Date.UTC(2025, 0, 1);

  try {
    const insert = database.prepare(
      "INSERT INTO history (url, title, origin, visited_at) VALUES (?, ?, ?, ?)",
    );

    database.exec("BEGIN");

    for (let i = 0; i < rows; i++) {
      const host = HOSTS[Math.floor(next() * HOSTS.length)]!;
      const word = PATH_WORDS[Math.floor(next() * PATH_WORDS.length)]!;
      const url = `https://${host}/${word}/${i}`;

      insert.run(url, `${word} ${i} – ${host}`, null, start + i * 60_000);
    }

    database.exec("COMMIT");
  } finally {
    database.close();
  }
}
