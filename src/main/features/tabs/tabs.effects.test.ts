import { it, expect } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { monitor } from "./tabs.effects";
import type { Msg } from "./tabs.program";

it.effect("only samples pressure every 15 seconds and stops with its scope", () =>
  Effect.gen(function* () {
    const ticks: Msg[] = [];
    let samples = 0;
    const timers = { freezeAfter: 2000, unloadAfter: null, pressure: true };

    const fiber = yield* monitor(
      timers,
      (msg) => ticks.push(msg),
      () => ++samples > 0,
    ).pipe(Effect.forkScoped);

    yield* TestClock.adjust("14 seconds");
    expect(samples).toBe(0);
    yield* TestClock.adjust("1 second");
    expect(ticks.at(-1)).toMatchObject({ pressure: true });
    yield* Fiber.interrupt(fiber);
    yield* TestClock.adjust("30 seconds");
    expect(samples).toBe(1);
  }),
);
