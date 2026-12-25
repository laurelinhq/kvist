import { setTimeout as sleep } from "node:timers/promises";
import { expect, test } from "vite-plus/test";
import { calibrateClock, pollUntil } from "./kvist.ts";

test("calibrates a remote clock using the shortest round trip", async () => {
  const local = [100, 120, 130, 132, 140, 150, 160, 170, 180, 190];
  const remote = [85, 106, 115, 135, 155];

  const clock = await calibrateClock(
    async () => remote.shift(),
    () => local.shift()!,
  );

  expect(clock).toEqual({ roundTrip: 2, offset: -25 });
  expect(100 - clock.offset - 120).toBe(5);
});

test("rejects a clock with no usable reading", async () => {
  await expect(calibrateClock(async () => null)).rejects.toThrow("could not calibrate");
});

test("pollUntil resolves when a check passes", async () => {
  let checks = 0;

  await expect(pollUntil(async () => ++checks === 2, 1000, 1)).resolves.toBeUndefined();
  expect(checks).toBe(2);
});

test("pollUntil rejects a check that has not answered by the deadline", async () => {
  await expect(pollUntil(() => sleep(100, true), 10, 1)).rejects.toThrow("after 10 ms");
});

test("pollUntil does not accept a late success before the timer callback runs", async () => {
  const run = pollUntil(
    async () => {
      const until = performance.now() + 40;

      while (performance.now() < until) {
        // Hold the event loop so the timeout callback cannot run first.
      }

      return true;
    },
    20,
    1,
  );

  await expect(run).rejects.toThrow("after 20 ms");
});
