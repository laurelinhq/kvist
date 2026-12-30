import { expect, it } from "@effect/vitest";
import { Effect, Exit, Scope } from "effect";
import { TestClock } from "effect/testing";
import { chromeLink } from "../links";
import { program } from "./program";
import { projectWindow, throttleDownloads } from "./projections";

it("skips native views and open overlays when only a tab snapshot changes", () => {
  const initial = program.init.model;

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
