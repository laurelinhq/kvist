import { get } from "node:http";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { serveSite, type Site } from "./server.ts";
import { heavyPage, heavyScript, lightPage, random } from "./sites.ts";

let site: Site;

beforeAll(async () => {
  site = await serveSite();
});

afterAll(() => site.close());

test("the same seed gives the same pages", () => {
  expect(random(1)()).toBe(random(1)());
  expect(lightPage(3).body).toBe(lightPage(3).body);
  expect(lightPage(3).body).not.toBe(lightPage(4).body);
  expect(heavyPage("http://a").body).toBe(heavyPage("http://a").body);
});

test("the heavy script is about its target size", () => {
  const kb = heavyScript().body.length / 1024;

  expect(kb).toBeGreaterThan(1500);
  expect(kb).toBeLessThan(1600);
});

test("serves generated pages and rejects unknown paths", async () => {
  const page = await fetch(`${site.origin}/page/7`);

  expect(page.status).toBe(200);
  expect(await page.text()).toContain("<title>Page 7:");
  expect((await fetch(`${site.origin}/img/3.svg`)).headers.get("content-type")).toBe(
    "image/svg+xml",
  );
  expect((await fetch(`${site.origin}/nope`)).status).toBe(404);
});

test("rejects a malformed request target and keeps serving pages", async () => {
  const status = await new Promise<number | undefined>((done, failed) => {
    get(site.origin, { path: "//" }, (response) => {
      response.resume();
      response.on("end", () => done(response.statusCode));
    }).on("error", failed);
  });

  expect(status).toBe(400);
  expect((await fetch(`${site.origin}/page/7`)).status).toBe(200);
});
