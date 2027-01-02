import { expect, it } from "@effect/vitest";
import { Effect, Exit, Scope } from "effect";
import { TestClock } from "effect/testing";
import { chromeLink } from "../links";
import { program } from "./program";
import { delaySaves, projectWindow, throttleDownloads } from "./projections";

const initial = program.init.model;

it("skips native views and open overlays when only a tab snapshot changes", () => {
  const before = {
    ...initial,
    palette: { ...initial.palette, open: true },
    setup: { ...initial.setup, open: true },
  };

  let calls = 0;
  const count = () => calls++;

  const project = projectWindow({
    chrome: chromeLink(() => ({ tabs: [], activeId: null })).send,
    downloads: count,
    reconcile: count,
    lights: count,
    refresh: count,
    config: count,
    completion: count,
    palette: count,
    setup: count,
    session: count,
  });

  project({ ...before, tabs: { ...before.tabs, snapshots: new Map() } }, before);
  expect(calls).toBe(0);
  project(
    {
      ...before,
      tabs: { ...before.tabs, contentRect: { ...before.tabs.contentRect, width: 120 } },
    },
    before,
  );
  expect(calls).toBe(3);
});

it.effect("downloads publish the latest value every 100 ms and stop with the window", () =>
  Effect.gen(function* () {
    const scope = yield* Scope.make();
    const seen: unknown[] = [];
    const send = yield* throttleDownloads((items) => seen.push(items)).pipe(Scope.provide(scope));
    const last: never[] = [];
    send([]);
    yield* TestClock.adjust("1 millis");
    send([]);
    send(last);
    yield* TestClock.adjust("98 millis");
    expect(seen).toHaveLength(1);
    yield* TestClock.adjust("1 millis");
    expect(seen[1]).toBe(last);
    send([]);
    yield* Scope.close(scope, Exit.void);
    yield* TestClock.adjust("1 second");
    expect(seen).toHaveLength(2);
  }),
);

const tab = (url: string, title: string) => ({
  id: 1,
  url,
  title,
  favicon: null,
  loading: false,
  canGoBack: false,
  canGoForward: false,
  zoomLevel: 0,
  bookmarked: false,
});

const showing = (url: string, title = "") => ({
  ...initial,
  tabs: { ...initial.tabs, order: [1], activeId: 1, snapshots: new Map([[1, tab(url, title)]]) },
});

it("asks for a save when an address, the order, the selection or the answer changes", () => {
  let saves = 0;
  const ignore = () => {};

  const project = projectWindow({
    chrome: chromeLink(() => ({ tabs: [], activeId: null })).send,
    downloads: ignore,
    reconcile: ignore,
    lights: ignore,
    refresh: ignore,
    config: ignore,
    completion: ignore,
    palette: ignore,
    setup: ignore,
    session: () => saves++,
  });

  const before = showing("https://a/");
  const { order } = before.tabs;
  const titled = showing("https://a/", "tick");

  project(before);
  project({ ...titled, tabs: { ...titled.tabs, order } }, before);
  expect(saves).toBe(0);

  const moved = showing("https://b/");

  project({ ...moved, tabs: { ...moved.tabs, order } }, before);
  expect(saves).toBe(1);
  project({ ...before, tabs: { ...before.tabs, order: [1, 2] } }, before);
  expect(saves).toBe(2);
  project({ ...before, tabs: { ...before.tabs, activeId: null } }, before);
  expect(saves).toBe(3);
  project({ ...before, session: { ...before.session, phase: "open" } }, before);
  expect(saves).toBe(4);
});

it.effect("saves 3 s after the first change, however steady the changes", () =>
  Effect.gen(function* () {
    const scope = yield* Scope.make();
    let saves = 0;
    const change = yield* delaySaves(() => saves++).pipe(Scope.provide(scope));

    yield* TestClock.adjust("1 minute");
    expect(saves).toBe(0);

    for (let second = 0; second < 3; second++) {
      change();
      yield* TestClock.adjust("990 millis");
    }

    expect(saves).toBe(0);
    yield* TestClock.adjust("30 millis");
    expect(saves).toBe(1);
    yield* TestClock.adjust("1 minute");
    expect(saves).toBe(1);

    change();
    yield* TestClock.adjust("1 second");
    yield* Scope.close(scope, Exit.void);
    yield* TestClock.adjust("1 minute");
    expect(saves).toBe(1);
  }),
);
