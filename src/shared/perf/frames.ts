import { Effect } from "effect";
import { perfDocument } from "../agent-document";
import type { Mode } from "../schema/browser";

export interface ModePaint {
  readonly mode: Mode;
  /** When the frame began, and when its post-paint task ran, on the same clock. */
  readonly beforePaint: number;
  readonly at: number;
}

export interface Frames {
  readonly changed: (mode: Mode) => void;
  readonly take: (reset?: boolean) => {
    readonly firstFrame: number | null;
    readonly frames: ReadonlyArray<ModePaint>;
  };
}

/** Measure the child's first frame with content, not the opener's next paint. */
export function surfacePaint(node: Element): (() => void) | undefined {
  const view = node.ownerDocument.defaultView;

  if (!perfDocument() || view === null) return;
  const channel = new MessageChannel();

  const close = () => {
    channel.port1.close();
    channel.port2.close();
  };

  channel.port1.onmessage = () => {
    view.performance.clearMarks("kvist-surface");
    view.performance.mark("kvist-surface");
    close();
  };

  const id = view.requestAnimationFrame(() => {
    if (node.getBoundingClientRect().height > 0) channel.port2.postMessage(null);
    else close();
  });

  return () => {
    view.cancelAnimationFrame(id);
    close();
  };
}

const LIMIT = 4096;
const epochNow = (): number => performance.timeOrigin + performance.now();

function start(initial: Mode) {
  let firstFrame: number | null = null;
  let frames: ModePaint[] = [];
  let mode = initial;
  let pending: Mode | undefined;
  let raf: number | undefined;
  let channel: MessageChannel | undefined;

  const closeChannel = (): void => {
    channel?.port1.close();
    channel?.port2.close();
    channel = undefined;
  };

  const schedule = (): void => {
    if (raf !== undefined || channel !== undefined) return;
    raf = requestAnimationFrame(() => {
      raf = undefined;
      const paintedMode = pending;
      const beforePaint = epochNow();

      pending = undefined;
      // A rAF callback runs before paint. This task runs after that frame's render work.
      channel = new MessageChannel();
      channel.port1.onmessage = () => {
        closeChannel();
        const at = epochNow();

        firstFrame ??= at;

        if (paintedMode !== undefined && frames.length < LIMIT) {
          frames.push({ mode: paintedMode, beforePaint, at });
        }

        if (pending !== undefined) schedule();
      };

      channel.port2.postMessage(null);
    });
  };

  const probe: Frames = {
    changed: (next) => {
      if (next === mode) return;
      mode = next;
      pending = next;
      schedule();
    },
    take: (reset = false) => {
      const taken = { firstFrame, frames };

      if (reset) frames = [];

      return taken;
    },
  };

  // SAFETY: `tea/inspect.ts` owns `loops`; only the frame probe writes `perf`.
  const global = globalThis as { __kvist?: { perf?: Frames } };

  global.__kvist ??= {};
  global.__kvist.perf = probe;
  schedule();

  return {
    probe,
    close: () => {
      if (raf !== undefined) cancelAnimationFrame(raf);
      closeChannel();

      if (global.__kvist?.perf === probe) delete global.__kvist.perf;
    },
  };
}

/** Publishes the paint probe for as long as the chrome document scope is open. */
export const watchFrames = (initial: Mode) =>
  Effect.acquireRelease(
    Effect.sync(() => start(initial)),
    ({ close }) => Effect.sync(close),
  ).pipe(Effect.map(({ probe }) => probe));
