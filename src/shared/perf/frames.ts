/**
 * When a chrome-side document paints, for `pnpm perf`. Times are wall-clock
 * milliseconds, so the runner can pair them with key arrivals in main.
 */
export interface Frames {
  /** The document's model changed; note the first paint that shows it. */
  readonly changed: () => void;
  /** The first paint, and the paints after changes, since the last reset. */
  readonly take: (reset?: boolean) => {
    readonly firstFrame: number | null;
    readonly frames: ReadonlyArray<number>;
  };
}

/** Most paints kept between two reads. */
const LIMIT = 4096;

const epochNow = (): number => performance.timeOrigin + performance.now();

/**
 * Calls `done` once the next frame has been painted. A rAF callback runs
 * before paint, so a message posted from it lands after.
 */
function afterNextPaint(done: (at: number) => void): void {
  requestAnimationFrame(() => {
    const channel = new MessageChannel();

    channel.port1.onmessage = () => {
      channel.port1.close();
      done(epochNow());
    };

    channel.port2.postMessage(null);
  });
}

/** Starts watching paints, and exposes them on `globalThis.__kvist.perf` for the bridge. */
export function watchFrames(): Frames {
  let firstFrame: number | null = null;
  let frames: number[] = [];
  let waiting = false;

  afterNextPaint((at) => {
    firstFrame = at;
  });

  const frameProbe: Frames = {
    changed: () => {
      if (waiting) return;
      waiting = true;
      afterNextPaint((at) => {
        waiting = false;

        if (frames.length < LIMIT) frames.push(at);
      });
    },
    take: (reset = false) => {
      const taken = { firstFrame, frames };

      if (reset) frames = [];

      return taken;
    },
  };

  // SAFETY: `__kvist` is shared with `tea/inspect.ts`, which owns `loops`; this file owns `perf`.
  const global = globalThis as { __kvist?: { perf?: Frames } };

  global.__kvist ??= {};
  global.__kvist.perf = frameProbe;

  return frameProbe;
}
