// Writes test data into an agent profile before Kvist starts.
import { copyFileSync, existsSync, mkdirSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { random } from "./sites.ts";

/** Where Kvist keeps its data inside an agent profile (`src/main/paths.ts`). */
export const dataDirOf = (profile: string): string => join(profile, "data", "kvist");

export const databaseOf = (profile: string): string => join(dataDirOf(profile), "kvist.sqlite");

const ENGINE_FILE = "adblocker-engine.bin";

export const engineOf = (profile: string): string => join(dataDirOf(profile), ENGINE_FILE);

/**
 * Copies the cached ad-block engine into the profile. Its time is set to now,
 * because Kvist refetches the lists for an engine older than a day.
 */
export function copyEngine(cache: string, profile: string): void {
  const target = engineOf(profile);

  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(cache, target);
  const now = new Date();

  utimesSync(target, now, now);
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
