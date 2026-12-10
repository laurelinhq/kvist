import { expect, test } from "vite-plus/test";
import { DEFAULT_SEARCH_URL, originOf, resolveUrl, siteLabel } from "./url";

test("a URL with a scheme is returned as typed", () => {
  expect(resolveUrl("https://example.com")).toBe("https://example.com");
  expect(resolveUrl("kvist://newtab")).toBe("kvist://newtab");
});

test("a bare host is opened over https", () => {
  expect(resolveUrl("example.com")).toBe("https://example.com");
});

test("anything else goes to the default search template", () => {
  expect(DEFAULT_SEARCH_URL).toContain("{q}");
  expect(resolveUrl("some words")).toBe("https://duckduckgo.com/?q=some%20words");
});

test("a custom template has {q} replaced with the encoded query", () => {
  expect(resolveUrl("some words", "https://search.example/find?q={q}&lang=en")).toBe(
    "https://search.example/find?q=some%20words&lang=en",
  );
});

test("the query is encoded into the template, not concatenated", () => {
  expect(resolveUrl("a&b=c", "https://search.example/?q={q}")).toBe(
    "https://search.example/?q=a%26b%3Dc",
  );
});

test("originOf returns the parsed origin for persistable schemes", () => {
  expect(originOf("https://example.com/path")).toBe("https://example.com");
  expect(originOf("https://example.com:8080/path")).toBe("https://example.com:8080");
  expect(originOf("http://example.com/")).toBe("http://example.com");
  expect(originOf("kvist://newtab")).toBe("kvist://newtab");
  expect(originOf("file:///home/user/x.html")).toBe("file://");
});

test("originOf returns null for opaque and unsupported origins", () => {
  expect(originOf("about:blank")).toBeNull();
  expect(originOf("data:text/html,hi")).toBeNull();
  expect(originOf("blob:https://example.com/abc")).toBeNull();
  expect(originOf("mailto:foo@bar.com")).toBeNull();
  expect(originOf("not a url")).toBeNull();
});

test("siteLabel names a web page by its whole host, keeping www and a port", () => {
  expect(siteLabel("https://www.example.com/a/b?q=1#x")).toBe("www.example.com");
  expect(siteLabel("https://example.com/")).toBe("example.com");
  expect(siteLabel("https://www.com/")).toBe("www.com");
  expect(siteLabel("http://127.0.0.1:8765/page")).toBe("127.0.0.1:8765");
  expect(siteLabel("https://[::1]:3000/")).toBe("[::1]:3000");
});

test("siteLabel names local pages and files without their path", () => {
  expect(siteLabel("kvist://newtab")).toBe("kvist://newtab");
  expect(siteLabel("kvist://settings/#layout")).toBe("kvist://settings");
  expect(siteLabel("file:///home/me/My%20Notes.html")).toBe("My Notes.html");
  expect(siteLabel("file:///tmp/100%25.txt")).toBe("100%.txt");
  expect(siteLabel("file:///")).toBe("file://");
});

test("siteLabel keeps direction controls encoded without hiding right-to-left text", () => {
  expect(siteLabel("file:///home/me/My%20Notes%E2%80%AE.html")).toBe("My Notes%E2%80%AE.html");
  expect(siteLabel("file:///home/me/%D7%A9%D7%9C%D7%95%D7%9D.txt")).toBe("שלום.txt");
});

test("siteLabel distinguishes direction controls from their literal percent spelling", () => {
  expect(siteLabel("file:///home/me/Notes%E2%80%AE.html")).toBe("Notes%E2%80%AE.html");
  expect(siteLabel("file:///home/me/Notes%25E2%2580%25AE.html")).toBe("Notes%25E2%2580%25AE.html");
  expect(siteLabel("file:///home/me/Notes%2525E2%252580%2525AE.html")).toBe(
    "Notes%2525E2%252580%2525AE.html",
  );
});

test("siteLabel is empty for no URL and keeps what it cannot shorten", () => {
  expect(siteLabel("")).toBe("");
  expect(siteLabel("   ")).toBe("");
  expect(siteLabel("about:blank")).toBe("about:blank");
  expect(siteLabel("data:text/html,hi")).toBe("data:");
  expect(siteLabel("not a url")).toBe("not a url");
});
