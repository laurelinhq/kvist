import { Option, Redacted, Schema } from "effect";

const historySchemes = new Set(["http:", "https:", "kvist:", "file:", "about:", "data:"]);

function safeHistoryUrl(url: string): boolean {
  const parsed = URL.parse(url);

  return parsed !== null && historySchemes.has(parsed.protocol);
}

const Entry = Schema.Struct({
  url: Schema.String.check(Schema.makeFilter(safeHistoryUrl)),
  title: Schema.String,
  pageState: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9+/]*={0,2}$/))),
});

const History = Schema.Struct({
  entries: Schema.NonEmptyArray(Entry),
  index: Schema.Int,
}).check(Schema.makeFilter(({ entries, index }) => index >= 0 && index < entries.length));

export const SavedHistory = Schema.Redacted(History);

export type SavedHistory = typeof SavedHistory.Type;

const decodeHistory = Schema.decodeUnknownOption(History);
const MAX_HISTORY_BYTES = 2 * 1024 * 1024;

export function savedHistory(
  url: string,
  raw: (typeof StoredTab.Type)["history"],
): SavedHistory | null {
  if (raw == null || Buffer.byteLength(JSON.stringify(raw)) > MAX_HISTORY_BYTES) return null;
  const decoded = decodeHistory(raw);

  if (Option.isNone(decoded) || decoded.value.entries[decoded.value.index]?.url !== url)
    return null;

  return Redacted.make(decoded.value);
}

const metadata = {
  url: Schema.NonEmptyString,
  title: Schema.String,
  favicon: Schema.NullOr(Schema.String),
};

const StoredTab = Schema.Struct({ ...metadata, history: Schema.optionalKey(Schema.Unknown) });
export const StoredTabs = Schema.Array(Schema.Union([Schema.NonEmptyString, StoredTab]));
export const SessionTab = Schema.Struct({ ...metadata, history: Schema.NullOr(SavedHistory) });

export type SessionTab = typeof SessionTab.Type;

export function readTab(tab: (typeof StoredTabs.Type)[number]): SessionTab {
  if (Schema.is(Schema.String)(tab)) return { url: tab, title: tab, favicon: null, history: null };

  return { ...tab, history: savedHistory(tab.url, tab.history) };
}

export function storeTab(tab: SessionTab): typeof StoredTab.Type {
  return { ...tab, history: tab.history === null ? null : Redacted.value(tab.history) };
}

export const WindowBounds = Schema.Struct({
  width: Schema.Int,
  height: Schema.Int,
  x: Schema.NullOr(Schema.Int),
  y: Schema.NullOr(Schema.Int),
});

export type WindowBounds = typeof WindowBounds.Type;

/** No tabs means the user closed them all: only the window's place is worth keeping. */
export const SessionState = Schema.Struct({
  tabs: Schema.Array(SessionTab),
  activeIndex: Schema.Int,
  ...WindowBounds.fields,
  /** False while Kvist runs, so a row that still says so was left by a crash. */
  cleanExit: Schema.Boolean,
});

export type SessionState = typeof SessionState.Type;
