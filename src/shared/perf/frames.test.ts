import { Effect, Exit, Scope } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { watchFrames } from "./frames";

afterEach(() => vi.unstubAllGlobals());

function fakeFrames() {
  const pending = new Map<number, () => void>();
  let next = 0;

  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
    pending.set(++next, cb);

    return next;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => pending.delete(id));

  return {
    pending,
    paint: () => {
      for (const [id, callback] of pending) {
        pending.delete(id);
        callback();
      }
    },
  };
}

test("mode changes waiting on a post-paint task get their own frame", async () => {
  const { paint } = fakeFrames();
  const scope = Effect.runSync(Scope.make());
  const probe = Effect.runSync(watchFrames("normal").pipe(Scope.provide(scope)));

  try {
    probe.changed("insert");
    paint();
    probe.changed("normal");
    await vi.waitFor(() =>
      expect(probe.take().frames.map((frame) => frame.mode)).toEqual(["insert"]),
    );
    paint();
    await vi.waitFor(() =>
      expect(probe.take().frames.map((frame) => frame.mode)).toEqual(["insert", "normal"]),
    );
  } finally {
    Effect.runSync(Scope.close(scope, Exit.void));
  }
});

test("closing the scope cancels a pending animation frame and unpublishes the probe", () => {
  const { pending } = fakeFrames();
  const scope = Effect.runSync(Scope.make());

  Effect.runSync(watchFrames("normal").pipe(Scope.provide(scope)));
  expect(pending.size).toBe(1);
  Effect.runSync(Scope.close(scope, Exit.void));
  expect(pending.size).toBe(0);
  expect(Object.getOwnPropertyDescriptor(globalThis, "__kvist")?.value).not.toHaveProperty("perf");
});
