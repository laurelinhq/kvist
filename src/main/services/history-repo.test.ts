import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { repoRunner, type RepoRunner } from "../db/test-repos";
import { formatErrorPageUrl } from "../error-page";
import { HistoryRepo, type RecordInput } from "./history-repo";

let runner: RepoRunner<HistoryRepo["Service"]>;

beforeEach(() => {
  runner = repoRunner(HistoryRepo, HistoryRepo.layer);
});

afterEach(() => runner.dispose());

const history = {
  record: (input: RecordInput) => runner.run((repo) => repo.record(input)),
  search: (pattern: string, limit?: number) => runner.run((repo) => repo.search(pattern, limit)),
  recent: (limit?: number) => runner.run((repo) => repo.recent(limit)),
  retitle: (id: number, title: string) => runner.run((repo) => repo.retitle(id, title)),
};

const record = (url: string, title = url, visitedAt = 1): boolean =>
  history.record({ url, title, visitedAt }) !== null;

test("record writes a row and the URL comes back from recent", () => {
  expect(record("https://example.com/", "Example", 1000)).toBe(true);
  const rows = history.recent();
  expect(rows).toHaveLength(1);
  expect(rows[0]?.url).toBe("https://example.com/");
  expect(rows[0]?.title).toBe("Example");
  expect(rows[0]?.origin).toBe("https://example.com");
  expect(rows[0]?.visitedAt).toBe(1000);
});

test("record drops error-page wrappers and does not pollute the table", () => {
  const wrapper = formatErrorPageUrl({
    code: -105,
    description: "name not resolved",
    url: "https://gone.example/",
  });

  expect(record(wrapper)).toBe(false);
  expect(history.recent()).toEqual([]);
});

test("record drops URLs with an opaque origin", () => {
  expect(record("data:text/html,hi")).toBe(false);
  expect(record("about:blank")).toBe(false);
  expect(record("blob:https://example.com/abc")).toBe(false);
  expect(record("mailto:foo@bar.com")).toBe(false);
  expect(history.recent()).toEqual([]);
});

test("record drops inputs that fail validation", () => {
  expect(record("not a url")).toBe(false);
  expect(record("")).toBe(false);
  expect(record("https://example.com/", "", 1)).toBe(false);
  expect(record("https://example.com/", "ok", -1)).toBe(false);
  expect(history.recent()).toEqual([]);
});

test("record appends a row per call, treating reloads as their own visit", () => {
  record("https://example.com/", "First", 1);
  record("https://example.com/", "Second", 2);
  expect(history.recent()).toHaveLength(2);
});

test("record returns the id of the row it wrote, and null for a skipped one", () => {
  const id = history.record({ url: "https://example.com/", title: "Example", visitedAt: 1 });

  expect(history.recent()[0]?.id).toBe(id);
  expect(history.record({ url: "data:text/html,hi", title: "x", visitedAt: 2 })).toBeNull();
});

test("retitle names only the visit it is given", () => {
  const url = "https://example.com/";
  const first = history.record({ url, title: url, visitedAt: 1 });
  history.record({ url, title: url, visitedAt: 2 });

  history.retitle(first!, "Example");

  expect(history.recent().map((row) => [row.visitedAt, row.title])).toEqual([
    [2, url],
    [1, "Example"],
  ]);
});

test("retitle ignores an empty title", () => {
  const id = history.record({ url: "https://example.com/", title: "Example", visitedAt: 1 });

  history.retitle(id!, "");

  expect(history.recent()[0]?.title).toBe("Example");
});

test("search matches URL substrings", () => {
  record("https://example.com/", "Example", 1);
  record("https://other.com/", "Other", 2);
  record("https://example.com/page", "Example Page", 3);

  const hits = history.search("example");
  expect(hits.map((row) => row.url)).toEqual(["https://example.com/page", "https://example.com/"]);
});

test("search matches title substrings", () => {
  record("https://a.example/", "About Example", 1);
  record("https://b.example/", "Unrelated", 2);
  // Both URLs match the URL filter; the title-only match is the older one.
  expect(history.search("example").map((row) => row.title)).toEqual(["Unrelated", "About Example"]);
});

test("search returns rows newest first", () => {
  record("https://a.example/", "A", 1);
  record("https://b.example/", "B", 2);
  record("https://c.example/", "C", 3);
  expect(history.search("example").map((row) => row.visitedAt)).toEqual([3, 2, 1]);
});

test("search returns one row per URL, so repeat visits leave room for others", () => {
  record("https://old.example/", "Old", 1);

  for (let i = 2; i < 12; i++) record("https://busy.example/", `Busy ${i}`, i);

  expect(history.search("example", 2).map((row) => [row.url, row.title, row.visitedAt])).toEqual([
    ["https://busy.example/", "Busy 11", 11],
    ["https://old.example/", "Old", 1],
  ]);
});

test("search respects the limit", () => {
  for (let i = 0; i < 10; i++) record(`https://x.example/${i}`, `X ${i}`, i);
  expect(history.search("example", 3)).toHaveLength(3);
});

test("search returns all rows when the limit is above the hard cap", () => {
  for (let i = 0; i < 5; i++) record(`https://y.example/${i}`, `Y ${i}`, i);
  // The cap is 500; five rows is well under it, so this returns all of them.
  expect(history.search("example", 1000)).toHaveLength(5);
});

test("search returns no rows for an empty pattern", () => {
  record("https://example.com/", "Example", 1);
  expect(history.search("")).toEqual([]);
});

test("search treats '%' as a literal, not a wildcard", () => {
  // A user typing `%` into a search box should not turn the query into
  // "match anything" — this is the regression the LIKE-escape fix
  // exists to prevent.
  record("https://example.com/100%", "Sale", 1);
  record("https://other.com/", "Other", 2);
  expect(history.search("%").map((row) => row.url)).toEqual(["https://example.com/100%"]);
});

test("search treats '_' as a literal, not a single-char wildcard", () => {
  record("https://example.com/a_b", "X", 1);
  record("https://example.com/axb", "Y", 2);
  // '_' matches one character in raw LIKE, so without escaping this
  // would return both rows.
  expect(history.search("_").map((row) => row.url)).toEqual(["https://example.com/a_b"]);
});

test("search treats '\\' as a literal escape character in the query", () => {
  record("https://example.com/path\\file", "X", 1);
  record("https://example.com/pathXfile", "Y", 2);
  // Without escape handling, the backslash collides with our ESCAPE
  // clause and the second row would also match.
  expect(history.search("\\").map((row) => row.url)).toEqual(["https://example.com/path\\file"]);
});

test("recent respects the limit", () => {
  for (let i = 0; i < 10; i++) record(`https://z.example/${i}`, `Z ${i}`, i);
  expect(history.recent(3)).toHaveLength(3);
});

test("the origin column preserves port and scheme", () => {
  record("https://example.com:8443/path", "Example", 1);
  expect(history.recent()[0]?.origin).toBe("https://example.com:8443");
});

test("kvist:// and file:// origins are persistable", () => {
  record("kvist://newtab", "New Tab", 1);
  record("file:///home/user/x.html", "Local", 2);
  expect(history.recent()).toHaveLength(2);
});

test("search returns the newest matching title for a URL even if a later visit has another title", () => {
  const url = "https://docs.example/";
  record(url, "Almanac draft", 1);
  const match = history.record({ url, title: "Almanac final", visitedAt: 2 });
  record(url, "Homepage", 3);

  expect(history.search("almanac")).toEqual([
    { id: match, url, title: "Almanac final", origin: "https://docs.example", visitedAt: 2 },
  ]);
});

test("a renamed visit can be found by its new title, and loses its old title match", () => {
  const url = "https://docs.example/";
  const id = history.record({ url, title: "Placeholder", visitedAt: 1 });
  if (id === null) throw new Error("Expected the visit to be recorded");

  history.retitle(id, "Reader's 100% guide");

  expect(history.search("Placeholder")).toEqual([]);
  expect(history.search("Reader's 100%").map((row) => row.id)).toEqual([id]);
});
