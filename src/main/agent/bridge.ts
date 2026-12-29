import { createServer, type Server, type Socket } from "node:net";
import { dirname, isAbsolute } from "node:path";
import {
  app,
  nativeImage,
  screen,
  type NativeImage,
  type WebContents,
  webContents,
} from "electron";
import { Clock, Effect, FiberSet, FileSystem, Option, Result, Schema } from "effect";
import type { Scope } from "effect";
import { loopNamed, type Loop } from "../../shared/tea/inspect";
import { PRELOAD_WORLD } from "../../shared/page-channel";
import { PageEvent } from "../../shared/rpc/page";
import { pageInspection } from "../services/page-bridge";
import { type Bitmap, composite, placeAt } from "./composite";
import { keyEvents } from "./keys";
import { processes, startTrace, stopTrace } from "./measure";
import { perfMode, perfWithoutPagePreload } from "./mode";
import { epochNow, readProbe } from "./perf";
import {
  type AdblockStatus,
  parseRequest,
  type Reply,
  Request,
  replyLine,
  runnerOnly,
  tracePathForSocket,
} from "./protocol";
import {
  childViews,
  DOCUMENT_NAMES,
  documentContents,
  listTargets,
  resolveTarget,
  type Surfaces,
  type Target,
} from "./targets";

/** Why a bridge request has no answer. */
export class BridgeFailed extends Schema.TaggedError<BridgeFailed>()("BridgeFailed", {
  message: Schema.String,
}) {}

const fail = (message: string) => Effect.fail(new BridgeFailed({ message }));

const failure = (error: unknown) =>
  new BridgeFailed({ message: error instanceof Error ? error.message : String(error) });

const EvaluateReply = Schema.Struct({
  result: Schema.Struct({ value: Schema.optionalKey(Schema.Unknown) }),
  exceptionDetails: Schema.optionalKey(
    Schema.Struct({
      text: Schema.String,
      exception: Schema.optionalKey(
        Schema.Struct({ description: Schema.optionalKey(Schema.String) }),
      ),
    }),
  ),
});

const decodeEvaluate = Schema.decodeUnknownResult(EvaluateReply);

/** `Runtime.evaluate` over the debugger agent mode attached: it does not wait for a load to end. */
const runtimeEvaluate = (contents: WebContents, expression: string) =>
  Effect.tryPromise({
    try: () => {
      if (!contents.debugger.isAttached()) contents.debugger.attach("1.3");

      return contents.debugger.sendCommand("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      });
    },
    catch: failure,
  }).pipe(
    Effect.flatMap((raw: unknown) => {
      const reply = decodeEvaluate(raw);

      if (Result.isFailure(reply))
        return fail(`unexpected evaluate reply: ${reply.failure.message}`);
      const { result, exceptionDetails } = reply.success;

      if (exceptionDetails !== undefined) {
        return fail(exceptionDetails.exception?.description ?? exceptionDetails.text);
      }

      return Effect.succeed(result.value);
    }),
  );

const evaluate = (target: Target, js: string): Effect.Effect<unknown, BridgeFailed> =>
  target.kind === "page"
    ? Effect.tryPromise({
        try: () => target.contents.executeJavaScriptInIsolatedWorld(PRELOAD_WORLD, [{ code: js }]),
        catch: failure,
      })
    : runtimeEvaluate(target.contents, js);

type Method = "state" | "dispatch" | "busy" | "log" | "timings";

const LoopReply = Schema.Struct({
  value: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(Schema.String),
});

const decodeLoopReply = Schema.decodeUnknownResult(LoopReply);
const decodePageEvent = Schema.decodeUnknownResult(PageEvent);

/** The script that calls one loop's method inside a renderer, where `__kvist` lives. */
const loopScript = (name: string, method: Method, args: ReadonlyArray<unknown>): string =>
  `(() => {
    const loop = globalThis.__kvist?.loops?.[${JSON.stringify(name)}];
    if (loop === undefined) return { error: "loop ${name} is not registered yet" };
    const value = loop[${JSON.stringify(method)}](...${JSON.stringify(args)});
    return ${method === "dispatch"} && value.error !== undefined ? { error: value.error } : { value };
  })()`;

function callLocal(
  loop: Loop,
  method: Method,
  args: ReadonlyArray<unknown>,
): Effect.Effect<unknown, BridgeFailed> {
  const [first] = args;

  switch (method) {
    case "state":
      return Effect.succeed(loop.state(typeof first === "string" ? first : undefined));
    case "dispatch": {
      const result = loop.dispatch(first);

      return "error" in result ? fail(result.error) : Effect.succeed(result);
    }

    case "busy":
      return Effect.succeed(loop.busy());
    case "log":
      return Effect.succeed(loop.log(typeof first === "number" ? first : undefined));
    case "timings":
      return Effect.succeed(loop.timings(first === true));
  }
}

/** Chrome owns its slices even before the first child opens. */
function callLoop(
  surfaces: Surfaces,
  name: string,
  method: Method,
  args: ReadonlyArray<unknown>,
): Effect.Effect<unknown, BridgeFailed> {
  if (name === "main") {
    const main = loopNamed("main");

    return main === undefined ? fail("main loop is not registered") : callLocal(main, method, args);
  }

  if (name.startsWith("tab")) return fail(`a tab has no loop of its own; use page${name.slice(3)}`);
  const document = DOCUMENT_NAMES.find((known) => name === known);
  const owner = resolveTarget(surfaces, document ? "chrome" : name);

  if (typeof owner === "string") return fail(owner);
  const inspection = owner.kind === "page" ? pageInspection(owner.contents) : undefined;

  if (inspection && method === "dispatch") {
    const decoded = decodePageEvent(args[0]);

    if (Result.isFailure(decoded)) return fail(decoded.failure.message);

    return inspection.dispatch(decoded.success)
      ? Effect.succeed(null)
      : fail("page is not connected");
  }

  return evaluate(owner, loopScript(document ?? "page", method, args)).pipe(
    Effect.flatMap((raw) => {
      const reply = decodeLoopReply(raw ?? { error: `${name} did not answer` });

      if (Result.isFailure(reply)) return fail(`unexpected loop reply: ${reply.failure.message}`);

      if (reply.success.error !== undefined) return fail(reply.success.error);
      const value = reply.success.value;

      return Effect.succeed(
        method === "busy" && inspection && Array.isArray(value)
          ? [...value, ...inspection.busy()]
          : (value ?? null),
      );
    }),
  );
}

/** Every loop that exists right now, by the name `state` and `log` take. */
function loopNames(surfaces: Surfaces, includeFrozen = false): ReadonlyArray<string> {
  const documents = documentContents(surfaces, "chrome") ? ["chrome"] : [];

  return [
    "main",
    ...documents,
    ...(perfWithoutPagePreload
      ? []
      : surfaces
          .tabIds()
          .flatMap((id) => (!includeFrozen && surfaces.frozen(id) ? [] : [`page:${id}`]))),
  ];
}

interface Activity {
  readonly busy: Readonly<Record<string, ReadonlyArray<string>>>;
  readonly loading: ReadonlyArray<string>;
}

/** What is still running: Cmds per loop, and webContents still loading. */
const activity = (surfaces: Surfaces): Effect.Effect<Activity> =>
  Effect.gen(function* () {
    const busy: Record<string, ReadonlyArray<string>> = {};

    const loadingNow = () =>
      listTargets(surfaces).flatMap((target) => (target.loading ? [target.name] : []));

    const before = loadingNow();

    for (const name of loopNames(surfaces)) {
      // A loading tab cannot answer: an isolated-world evaluate waits for the load to end.
      if (before.includes(name.replace(/^page/, "tab"))) continue;

      const tags = yield* callLoop(surfaces, name, "busy", []).pipe(
        Effect.map((value) => (Array.isArray(value) ? value.map(String) : [])),
        Effect.catch((error) => Effect.succeed([`(unreachable: ${error.message})`])),
      );

      if (tags.length > 0) busy[name] = tags;
    }

    // Read again: a load that started during the queries must count too.
    return { busy, loading: [...new Set([...before, ...loadingNow()])] };
  });

const isQuiet = ({ busy, loading }: Activity): boolean =>
  Object.keys(busy).length === 0 && loading.length === 0;

/** Settled means quiet on two polls at least `QUIET_FOR` apart, so a Cmd that starts late is seen. */
const QUIET_FOR = 50;

function settle(surfaces: Surfaces, timeout: number): Effect.Effect<unknown, BridgeFailed> {
  return Effect.gen(function* () {
    const start = yield* Clock.currentTimeMillis;
    let quietSince: number | null = null;

    for (;;) {
      const now = yield* Clock.currentTimeMillis;
      const seen = yield* activity(surfaces);

      if (!isQuiet(seen)) quietSince = null;
      else if (quietSince === null) quietSince = now;
      else if (now - quietSince >= QUIET_FOR) return { settled: true, ms: now - start };

      if (now - start > timeout) {
        return yield* fail(`not settled after ${timeout} ms: ${JSON.stringify(seen)}`);
      }

      yield* Effect.sleep("25 millis");
    }
  }).pipe(
    // A query that hangs would keep the loop above from ever checking the time.
    Effect.timeoutOrElse({
      duration: timeout + 250,
      orElse: () => fail(`not settled after ${timeout} ms: a loop did not answer`),
    }),
  );
}

/** Default `keys` target: whichever has focus, else what would have it if the window did. */
function keyTarget(surfaces: Surfaces): Target | string {
  const window = surfaces.window();
  const views = window === undefined ? [] : childViews(window);

  const shown = (contents: WebContents) =>
    views.some((view) => view.contents === contents && view.visible);

  const candidates = (["palette", "setup", "tab", "chrome"] as const).flatMap((name) => {
    const target = resolveTarget(surfaces, name);

    if (typeof target === "string") return [];

    return name === "palette" || name === "setup"
      ? shown(target.contents)
        ? [target]
        : []
      : [target];
  });

  return (
    candidates.find((target) => target.contents.isFocused()) ??
    candidates[0] ??
    "nothing can take keys"
  );
}

function sendKeys(surfaces: Surfaces, name: string | undefined, keys: string) {
  const target = name === undefined ? keyTarget(surfaces) : resolveTarget(surfaces, name);

  if (typeof target === "string") return fail(target);
  const events = keyEvents(keys);

  if (events === undefined) return fail(`not vim key notation: ${keys}`);

  return Effect.sync(() => {
    for (const { type, keyCode, modifiers } of events) {
      target.contents.sendInputEvent({ type, keyCode, modifiers: [...modifiers] });
    }

    return {
      sent: events.length,
      target: target.kind === "document" ? target.name : `tab:${target.id ?? "active"}`,
    };
  });
}

const capture = (contents: WebContents): Effect.Effect<NativeImage, BridgeFailed> =>
  Effect.tryPromise({ try: () => contents.capturePage(), catch: failure }).pipe(
    Effect.timeoutOrElse({ duration: "5 seconds", orElse: () => fail("capture timed out") }),
  );

function bitmapOf(image: NativeImage, scale: number): Bitmap {
  const data = image.toBitmap({ scaleFactor: scale });
  const width = image.getSize(scale).width;

  return { width, height: width === 0 ? 0 : data.length / 4 / width, data };
}

/** The window as it looks: the chrome, then each visible child view over it. */
function shotWindow(surfaces: Surfaces) {
  return Effect.gen(function* () {
    const window = surfaces.window();

    if (window === undefined || window.isDestroyed()) return yield* fail("no window");
    const scale = screen.getDisplayMatching(window.getBounds()).scaleFactor;
    const base = bitmapOf(yield* capture(window.webContents), scale);
    const layers = [];

    for (const view of childViews(window)) {
      if (!view.visible || view.bounds.width === 0 || view.bounds.height === 0) continue;
      const bitmap = bitmapOf(yield* capture(view.contents), scale);

      layers.push({ bitmap, ...placeAt(view.bounds, scale) });
    }

    const { width, height, data } = composite(base, layers);

    const image = nativeImage.createFromBitmap(Buffer.from(data), {
      width,
      height,
      scaleFactor: scale,
    });

    return { png: image.toPNG().toString("base64"), width, height };
  });
}

function shot(surfaces: Surfaces, name: string | undefined) {
  if (name === undefined || name === "window") return shotWindow(surfaces);
  const target = resolveTarget(surfaces, name);

  if (typeof target === "string") return fail(target);

  return capture(target.contents).pipe(
    Effect.map((image) => ({ png: image.toPNG().toString("base64"), ...image.getSize() })),
  );
}

/** Each loop's log; merged by time when no loop is named, with `since` read as a time. */
function log(surfaces: Surfaces, name: string | undefined, since: number | undefined) {
  if (name !== undefined)
    return callLoop(surfaces, name, "log", since === undefined ? [] : [since]);

  return Effect.gen(function* () {
    const merged: Array<{ readonly loop: string; readonly at: number }> = [];

    for (const loop of loopNames(surfaces)) {
      const entries = yield* callLoop(surfaces, loop, "log", []).pipe(
        Effect.catch(() => Effect.succeed([])),
      );

      if (!Array.isArray(entries)) continue;

      for (const entry of entries) {
        const at = typeof entry?.at === "number" ? entry.at : 0;

        if (since === undefined || at > since) merged.push({ loop, ...entry, at });
      }
    }

    return merged.toSorted((a, b) => a.at - b.at);
  });
}

function perfReading<A>(read: Effect.Effect<A, BridgeFailed>): Effect.Effect<A | null> {
  return read.pipe(
    Effect.catch(() => Effect.succeed(null)),
    Effect.timeoutOrElse({ duration: "1 second", orElse: () => Effect.succeed(null) }),
  );
}

function loopTiming(surfaces: Surfaces, name: string, reset: boolean) {
  return Effect.suspend(() => {
    if (name.startsWith("page:")) {
      if (surfaces.frozen(Number(name.slice(5)))) return Effect.succeed(null);
      const target = resolveTarget(surfaces, name);

      // Isolated-world evaluation waits for the page load. Check at the point of use.
      if (typeof target === "string" || target.contents.isLoading()) return Effect.succeed(null);
    }

    return perfReading(callLoop(surfaces, name, "timings", [reset]));
  });
}

/** Rounds of the clock check; the fastest round wins. */
const CLOCK_ROUNDS = 5;

/**
 * How far the target's wall clock runs ahead of main's, in milliseconds. Each
 * process fixes its time origin at start, so clocks can differ by a frame.
 * The error is at most half the fastest round trip.
 */
function clockOffset(target: Target) {
  return Effect.gen(function* () {
    let best = { roundTrip: Infinity, offset: 0 };

    for (let i = 0; i < CLOCK_ROUNDS; i++) {
      const sent = epochNow();
      const remote = yield* evaluate(target, "performance.timeOrigin + performance.now()");
      const received = epochNow();

      if (typeof remote === "number" && received - sent < best.roundTrip) {
        best = { roundTrip: received - sent, offset: remote - (sent + received) / 2 };
      }
    }

    return best;
  });
}

interface PerfWindow {
  readonly missedReset: Set<string>;
  framesMissedReset: boolean;
}

/** A loop that missed the reset cannot distinguish old timings from this window's timings. */
function perf(surfaces: Surfaces, window: PerfWindow, reset: boolean) {
  return Effect.gen(function* () {
    const timings = yield* Effect.forEach(
      // Frozen loops must miss the reset explicitly so thawing cannot revive old samples.
      loopNames(surfaces, true),
      (name) => {
        const read =
          !reset && window.missedReset.has(name)
            ? Effect.succeed(null)
            : loopTiming(surfaces, name, reset);

        return read.pipe(Effect.map((value) => [name, value] as const));
      },
      { concurrency: 8 },
    );

    const chrome = resolveTarget(surfaces, "chrome");

    const frames =
      typeof chrome === "string" || (!reset && window.framesMissedReset)
        ? null
        : yield* perfReading(
            Effect.all({
              paints: evaluate(chrome, `globalThis.__kvist?.perf?.take(${reset}) ?? null`),
              clock: clockOffset(chrome),
            }),
          );

    const loops = Object.fromEntries(
      timings.map(([name, value]) => [name, window.missedReset.has(name) ? null : value] as const),
    );

    const paints = window.framesMissedReset ? null : frames;

    if (reset) {
      window.missedReset.clear();

      for (const [name, value] of timings) {
        if (value === null) window.missedReset.add(name);
      }

      window.framesMissedReset = frames === null || frames.paints === null;
    }

    return {
      at: epochNow(),
      webContents: webContents.getAllWebContents().length,
      main: readProbe(reset),
      loops,
      frames: paints,
    };
  });
}

/** Collects without running page JavaScript or granting a user gesture. */
const collectRenderer = (contents: WebContents) =>
  Effect.tryPromise({
    try: async () => {
      if (!contents.debugger.isAttached()) contents.debugger.attach("1.3");
      await contents.debugger.sendCommand("HeapProfiler.collectGarbage");

      return true;
    },
    catch: failure,
  });

/** Chrome and its children share a heap. Collect once per live renderer. */
function collectGarbage(surfaces: Surfaces) {
  return Effect.gen(function* () {
    // SAFETY: `gc` is a V8 extra that Node types do not declare.
    const gc = (globalThis as { gc?: () => void }).gc;

    gc?.();
    const collected = new Map<string, unknown>([["main", gc !== undefined]]);

    const seen = new Set<number>();

    for (const target of listTargets(surfaces)) {
      if (target.loading) continue;
      const resolved = resolveTarget(surfaces, target.name);

      if (typeof resolved === "string") continue;
      const contents = resolved.contents;
      const pid = contents.getOSProcessId();

      if (seen.has(pid)) continue;
      seen.add(pid);
      collected.set(
        target.name,
        yield* collectRenderer(contents).pipe(
          Effect.catch((error) => Effect.succeed(error.message)),
        ),
      );
    }

    return Object.fromEntries(collected);
  });
}

function trace(action: "start" | "stop", categories: string | undefined, socket: string) {
  return Effect.tryPromise({
    try: async () =>
      action === "start"
        ? { tracing: await startTrace(categories) }
        : { path: await stopTrace(tracePathForSocket(socket)) },
    catch: failure,
  });
}

function raise(surfaces: Surfaces) {
  return Effect.sync(() => {
    const window = surfaces.window();

    window?.show();
    app.focus({ steal: true });
    window?.focus();

    return { raised: window !== undefined };
  });
}

interface BridgeContext {
  readonly adblockStatus: () => AdblockStatus;
  readonly surfaces: Surfaces;
  readonly socket: string;
  readonly perfToken: string | undefined;
  readonly window: PerfWindow;
}

function handle(bridge: BridgeContext, request: Request): Effect.Effect<unknown, BridgeFailed> {
  const { surfaces, socket, window } = bridge;

  return Request.match(request, {
    Targets: () => Effect.sync(() => listTargets(surfaces)),
    State: ({ loop, path }) => callLoop(surfaces, loop, "state", path === undefined ? [] : [path]),
    Dispatch: ({ loop, msg }) => callLoop(surfaces, loop, "dispatch", [msg]),
    Keys: ({ target, keys }) => sendKeys(surfaces, target, keys),
    Eval: ({ target: name, js }) => {
      const target = resolveTarget(surfaces, name);

      return typeof target === "string" ? fail(target) : evaluate(target, js);
    },
    Shot: ({ target }) => shot(surfaces, target),
    Settle: ({ timeout }) => settle(surfaces, timeout ?? 5000),
    Log: ({ loop, since }) => log(surfaces, loop, since),
    Raise: () => raise(surfaces),
    Perf: ({ reset }) =>
      perfMode ? perf(surfaces, window, reset === true) : fail("Perf requires perf mode"),
    Adblock: () =>
      perfMode ? Effect.sync(bridge.adblockStatus) : fail("Adblock requires perf mode"),
    Processes: () =>
      perfMode ? Effect.sync(() => processes(surfaces)) : fail("Processes requires perf mode"),
    Gc: () => (perfMode ? collectGarbage(surfaces) : fail("Gc requires perf mode")),
    Trace: ({ action, categories }) =>
      perfMode ? trace(action, categories, socket) : fail("Trace requires perf mode"),
    // Forked, so the reply leaves before the app does.
    // `converse` quits once this reply is written.
    Quit: () => Effect.succeed({ quitting: true }),
  });
}

/** A reply line, and whether the app quits once it is written. */
interface Answer {
  readonly line: string;
  readonly quit: boolean;
}

function answer(bridge: BridgeContext, line: string): Effect.Effect<Answer> {
  const parsed = parseRequest(line);

  if (Result.isFailure(parsed)) {
    return Effect.succeed({
      line: replyLine({ ok: false, error: `bad request: ${parsed.failure.message}` }),
      quit: false,
    });
  }

  const wire = parsed.success;
  const request = "request" in wire ? wire.request : wire;

  const fromRunner =
    "perfToken" in wire && bridge.perfToken !== undefined && wire.perfToken === bridge.perfToken;

  const result =
    perfMode && runnerOnly(request) && !fromRunner
      ? fail("pnpm perf owns this session")
      : handle(bridge, request);

  return result.pipe(
    Effect.map((value): Reply => ({ ok: true, value: value ?? null })),
    Effect.catch((error) => Effect.succeed<Reply>({ ok: false, error: error.message })),
    Effect.catchDefect((defect) => Effect.succeed<Reply>({ ok: false, error: String(defect) })),
    Effect.map((reply) => ({
      line: replyLine(reply),
      quit: reply.ok && Request.guards.Quit(request),
    })),
  );
}

/** One connection: requests answered in the order they arrive, on fibers the bridge scope owns. */
function converse(socket: Socket, respond: (line: string) => Promise<Answer>): void {
  let buffered = "";
  let queue = Promise.resolve();

  socket.setEncoding("utf8");
  socket.on("error", () => socket.destroy());
  socket.on("data", (chunk: string) => {
    buffered += chunk;

    for (let end = buffered.indexOf("\n"); end !== -1; end = buffered.indexOf("\n")) {
      const line = buffered.slice(0, end);

      buffered = buffered.slice(end + 1);

      if (line.trim() === "") continue;
      queue = queue
        .then(() => respond(line))
        .then(
          ({ line: reply, quit }) => {
            // Outside every fiber: disposing the runtime at quit must not wait on the caller of `app.quit`.
            const after = () => {
              if (quit) app.quit();
            };

            if (socket.destroyed) after();
            else socket.write(reply, after);
          },
          // Interrupted because the bridge is closing: there is no one left to answer.
          () => {
            socket.destroy();
          },
        );
    }
  });
}

/** Refuses a socket other users could reach: a relative path, or a folder they can enter. */
const checkIsolation = (path: string) =>
  Effect.gen(function* () {
    // Node reads a numeric string as a TCP port.
    if (!isAbsolute(path))
      return yield* fail(`the bridge socket must be an absolute path: ${path}`);
    const fs = yield* FileSystem.FileSystem;
    const folder = yield* fs.stat(dirname(path));
    const owner = Option.getOrUndefined(folder.uid);

    if ((folder.mode & 0o077) !== 0 || (owner !== undefined && owner !== process.getuid?.())) {
      return yield* fail(`${dirname(path)} must be private to this user`);
    }
  }).pipe(Effect.mapError((error) => (error instanceof BridgeFailed ? error : failure(error))));

/**
 * Serves `pnpm drive` on a Unix socket at `path`, readable by this user only,
 * until the scope closes.
 */
export const serveBridge = (
  path: string,
  surfaces: Surfaces,
  adblockStatus: () => AdblockStatus,
): Effect.Effect<never, BridgeFailed, Scope.Scope | FileSystem.FileSystem> =>
  Effect.gen(function* () {
    yield* checkIsolation(path);

    const run = yield* FiberSet.makeRuntimePromise<never, Answer, never>();

    const bridge: BridgeContext = {
      surfaces,
      adblockStatus,
      socket: path,
      perfToken: process.env.KVIST_PERF_TOKEN || undefined,
      window: { missedReset: new Set(), framesMissedReset: false },
    };

    const respond = (line: string) => run(answer(bridge, line));

    yield* Effect.acquireRelease(
      Effect.callback<Server, BridgeFailed>((resume) => {
        const server = createServer((socket) => converse(socket, respond));

        server.once("error", (error) => resume(Effect.fail(failure(error))));
        // The socket is bound on this tick, so the umask covers it and nothing else.
        const previous = process.umask(0o177);

        try {
          server.listen({ path }, () => resume(Effect.succeed(server)));
        } finally {
          process.umask(previous);
        }
      }),
      (server) => Effect.sync(() => server.close()),
    );

    return yield* Effect.never;
  });
