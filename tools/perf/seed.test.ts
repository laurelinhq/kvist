import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vite-plus/test";
import type { BrowserState } from "../../src/shared/schema/browser.ts";
import {
  databaseOf,
  dataDirOf,
  engineOf,
  hasHistorySuggestion,
  seedEngine,
  seedHistory,
  verifySavedTabs,
} from "./seed.ts";

const browser: BrowserState = {
  tabs: ["http://localhost/page/1", "http://localhost/page/2"].map((url, id) => ({
    id,
    url,
    title: "",
    favicon: null,
    loading: false,
    canGoBack: false,
    canGoForward: false,
    zoomLevel: 1,
    bookmarked: false,
  })),
  activeId: 1,
};

function withSession(check: (profile: string, database: DatabaseSync) => void): void {
  const profile = mkdtempSync(join(tmpdir(), "kv-perf-seed-"));

  try {
    mkdirSync(dataDirOf(profile), { recursive: true });
    const database = new DatabaseSync(databaseOf(profile));

    try {
      database.exec(
        "CREATE TABLE session (id INTEGER PRIMARY KEY, tabs_json TEXT, active_index INTEGER)",
      );
      check(profile, database);
    } finally {
      database.close();
    }
  } finally {
    rmSync(profile, { recursive: true });
  }
}

test("seeds the pinned engine bytes after the source cache changes", () => {
  const dir = mkdtempSync(join(tmpdir(), "kv-perf-engine-"));

  try {
    const cache = join(dir, "cache");
    const profile = join(dir, "profile");
    const original = Buffer.from([0, 7, 255]);

    writeFileSync(cache, original);
    const pinned = readFileSync(cache);

    writeFileSync(cache, "replacement");
    seedEngine(pinned, profile);
    expect(readFileSync(engineOf(profile))).toEqual(original);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("history timing requires the seeded URL as a history suggestion", () => {
  withSession((profile, database) => {
    database.exec("CREATE TABLE history (url TEXT, title TEXT, origin TEXT, visited_at INTEGER)");
    const url = seedHistory(profile, 10);

    expect(
      database.prepare("SELECT url FROM history ORDER BY visited_at DESC LIMIT 1").get(),
    ).toEqual({ url });
    expect(hasHistorySuggestion(null, url)).toBe(false);
    expect(hasHistorySuggestion({ candidates: [] }, url)).toBe(false);
    expect(hasHistorySuggestion({ candidates: [{ kind: "bookmark", value: url }] }, url)).toBe(
      false,
    );
    expect(
      hasHistorySuggestion({ candidates: [{ kind: "history", value: "https://other/" }] }, url),
    ).toBe(false);
    const match = { kind: "history", value: url };

    expect(
      hasHistorySuggestion({ candidates: [match, { ...match, value: "https://other/" }] }, url),
    ).toBe(false);
    expect(hasHistorySuggestion({ candidates: [match] }, url)).toBe(true);
  });
});

test("verifySavedTabs accepts the saved tab order and selection", () => {
  withSession((profile, database) => {
    const urls = browser.tabs.map((tab) => tab.url);

    database.prepare("INSERT INTO session VALUES (1, ?, 1)").run(JSON.stringify(urls));
    expect(() => verifySavedTabs(profile, browser)).not.toThrow();
    database.prepare("UPDATE session SET tabs_json = ?").run(JSON.stringify(browser.tabs));
    expect(() => verifySavedTabs(profile, browser)).not.toThrow();
  });
});

test("verifySavedTabs rejects a missing session before relaunch", () => {
  withSession((profile) => {
    expect(() => verifySavedTabs(profile, browser)).toThrow("did not save a valid tab list");
  });
});

test("verifySavedTabs rejects a session that would restore a different tab", () => {
  withSession((profile, database) => {
    const urls = browser.tabs.map((tab) => tab.url);

    database.prepare("INSERT INTO session VALUES (1, ?, 0)").run(JSON.stringify(urls));
    expect(() => verifySavedTabs(profile, browser)).toThrow(
      "does not match the tabs open before quit",
    );
    database
      .prepare("UPDATE session SET tabs_json = ?, active_index = 1")
      .run(JSON.stringify(urls.reverse()));
    expect(() => verifySavedTabs(profile, browser)).toThrow(
      "does not match the tabs open before quit",
    );
  });
});
