import { expect, test } from "vite-plus/test";
import { handleRecentRequest, recentPages, stampNewtabFrame } from "./newtab-page";

const frame = { origin: "kvist://newtab", url: "kvist://newtab/" };

const details = {
  frame,
  requestHeaders: { "X-Kvist-NewTab": "forged", accept: "application/json" },
  resourceType: "xhr" as const,
};

const endpoint = "kvist://newtab/recent";

test("only a fetch from the new tab's own main frame receives a stamp", () => {
  const stripped = { accept: "application/json" };
  const foreign = { origin: "https://example.com", url: "https://example.com/" };
  const other = { ...frame, url: "kvist://newtab/config.json" };

  const disposed = {
    ...frame,
    get url(): string {
      throw new Error("disposed");
    },
  };

  expect(stampNewtabFrame(details, undefined)).toEqual(stripped);
  expect(stampNewtabFrame({ ...details, frame: null }, frame)).toEqual(stripped);
  expect(stampNewtabFrame(details, { ...frame })).toEqual(stripped);

  for (const invalid of [foreign, other, disposed]) {
    expect(stampNewtabFrame({ ...details, frame: invalid }, invalid)).toEqual(stripped);
  }

  expect(stampNewtabFrame({ ...details, resourceType: "mainFrame" }, frame)).toEqual(stripped);
  expect(stampNewtabFrame({ ...details, initiatorOrigin: foreign.origin }, frame)).toEqual(
    stripped,
  );
});

test("recent pages reject forged stamps and writes without caching the response", async () => {
  const forged = await handleRecentRequest(
    new Request(endpoint, { headers: details.requestHeaders }),
  );

  const headers = stampNewtabFrame(details, frame);
  const post = await handleRecentRequest(new Request(endpoint, { headers, method: "POST" }));

  expect(forged.status).toBe(403);
  expect(post.status).toBe(405);
  expect(forged.headers.get("cache-control")).toBe("no-store");
});

test("recent pages keep the latest title per web URL and cap the result at three", () => {
  const visits = [
    { title: "Newest", url: "https://example.com" },
    { title: "Duplicate", url: "https://example.com/" },
    { title: "Local", url: "http://localhost:8765/a" },
    { title: "Same host", url: "https://example.com/b?q=1" },
    { title: "Oldest", url: "https://example.org/" },
  ];

  expect(recentPages(visits)).toEqual([
    { title: "Newest", host: "example.com", url: "https://example.com/" },
    { title: "Local", host: "localhost:8765", url: "http://localhost:8765/a" },
    { title: "Same host", host: "example.com", url: "https://example.com/b?q=1" },
  ]);
});

test("recent pages skip internal, invalid and credential-bearing addresses", () => {
  const urls = [
    "kvist://newtab/",
    "invalid",
    "file:///tmp/test",
    "javascript:void(0)",
    "https://user@example.com/",
    "http://:secret@example.com/",
  ];

  expect(recentPages(urls.map((url) => ({ url, title: url })))).toEqual([]);
});
