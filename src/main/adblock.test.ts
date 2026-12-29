import { ElectronBlocker } from "@ghostery/adblocker-electron";
import {
  ByteSize,
  Effect,
  FileSystem,
  Layer,
  Logger,
  ManagedRuntime,
  Option,
  PlatformError,
} from "effect";
import type { Session } from "electron";
import { expect, test, vi } from "vite-plus/test";
import { Adblock } from "./adblock";

const CACHE = "/profile/adblocker-engine.bin";
const stale = () => new Date(Date.now() - 25 * 60 * 60 * 1000);
const specific = { adblock: true, adblockCosmetics: "specific" } as const;
const full = { ...specific, adblockCosmetics: "full" } as const;
const off = { ...full, adblock: false };

const oldEngine = ElectronBlocker.parse(
  "||old.example^\n||redirect.example^$script,redirect=empty.js",
);

oldEngine.updateResources(
  JSON.stringify({
    redirects: [
      { name: "empty.js", aliases: [], body: "/* empty */", contentType: "text/javascript" },
    ],
  }),
  "fixture",
);

const oldBytes = oldEngine.serialize();
const newBytes = ElectronBlocker.parse("||new.example^").serialize();

const failedFileOp = (method: string, reason: "NotFound" | "WriteZero") =>
  PlatformError.systemError({ _tag: reason, module: "FileSystem", method });

const missing = failedFileOp("readFile", "NotFound");
const diskFull = failedFileOp("writeFile", "WriteZero");

interface Download {
  readonly finish: (result: Effect.Effect<Uint8Array, "offline">) => void;
  cancelled: boolean;
}

type BeforeRequest = ElectronBlocker["onBeforeRequest"];

function setup(initial: Uint8Array | undefined, modified = new Date(), writeFails = false) {
  const files = new Map<string, Uint8Array>();
  const downloads: Download[] = [];
  const warning = vi.fn();
  let online: BeforeRequest | null = null;

  if (initial) files.set(CACHE, initial);

  const onBeforeRequest = vi.fn(
    (filter: Electron.WebRequestFilter | null, listener: BeforeRequest | null = null) => {
      online = filter === null ? null : listener;
    },
  );

  const onHeadersReceived = vi.fn();
  const registerPreloadScript = vi.fn(() => "full");
  const unregisterPreloadScript = vi.fn();
  const ipc = { handle: vi.fn(), removeHandler: vi.fn() };

  const readFile = vi.fn((path: string) => {
    const bytes = files.get(path);

    return bytes ? Effect.succeed(bytes) : Effect.fail(missing);
  });

  const stat = vi.fn(() =>
    Effect.succeed({
      type: "File" as const,
      mtime: Option.some(modified),
      atime: Option.none(),
      birthtime: Option.none(),
      dev: 0n,
      ino: Option.none(),
      mode: 0o600,
      nlink: Option.none(),
      uid: Option.none(),
      gid: Option.none(),
      rdev: Option.none(),
      size: ByteSize.bytes(0),
      blksize: Option.none(),
      blocks: Option.none(),
    }),
  );

  const writeFile = vi.fn((path: string, bytes: Uint8Array) =>
    writeFails ? Effect.fail(diskFull) : Effect.sync(() => void files.set(path, bytes)),
  );

  const rename = vi.fn((from: string, to: string) =>
    Effect.sync(() => {
      files.set(to, files.get(from)!);
      files.delete(from);
    }),
  );

  const layer = Adblock.layer({
    session: () => ({
      // SAFETY: the recorder supplies the only two WebRequest methods the service calls.
      webRequest: { onBeforeRequest, onHeadersReceived } as unknown as Session["webRequest"],
      registerPreloadScript,
      unregisterPreloadScript,
    }),
    path: CACHE,
    ipc,
    frame: () => undefined,
    preload: "/ghostery/preload.cjs",
    download: Effect.callback<Uint8Array, "offline">((finish) => {
      const task = { finish, cancelled: false };

      downloads.push(task);

      return Effect.sync(() => {
        task.cancelled = true;
      });
    }),
  }).pipe(
    Layer.provide(
      FileSystem.layerNoop({
        stat,
        readFile,
        writeFile,
        rename,
        remove: (path) => Effect.sync(() => void files.delete(path)),
      }),
    ),
    Layer.provideMerge(Logger.layer([Logger.make(warning)])),
  );

  const runtime = ManagedRuntime.make(layer);
  const service = runtime.runSync(Effect.service(Adblock));

  return {
    configure: (settings: Parameters<typeof service.configure>[0] = specific) =>
      runtime.runPromise(service.configure(settings)),
    status: service.status,
    quit: () => Effect.runSync(runtime.disposeEffect),
    downloads,
    registerPreloadScript,
    unregisterPreloadScript,
    onBeforeRequest,
    onHeadersReceived,
    readFile,
    writeFile,
    rename,
    warning,
    bytes: () => files.get(CACHE),
    check: (host: string) => {
      const reply = vi.fn();

      online?.(
        {
          id: 1,
          url: `https://${host}/ad.js`,
          resourceType: "script",
          referrer: "",
          method: "GET",
          timestamp: 0,
          uploadData: [],
        },
        reply,
      );

      return reply.mock.calls[0]?.[0];
    },
  };
}

test("off skips the cache and preload even if full is set", async () => {
  const app = setup(oldBytes);

  try {
    await app.configure(off);
    expect(app.readFile).not.toHaveBeenCalled();
    expect(app.registerPreloadScript).not.toHaveBeenCalled();
    expect(app.downloads).toHaveLength(0);
    expect(app.status().enabled).toBe(false);
  } finally {
    app.quit();
  }
});

test("fresh cache attaches document-only headers and no preload unless full is set", async () => {
  const app = setup(oldBytes);

  try {
    await app.configure();
    expect(app.check("old.example")).toEqual({ cancel: true });
    expect(app.check("redirect.example")).toEqual({
      redirectURL: expect.stringMatching(/^data:text\/javascript/),
    });
    expect(app.onHeadersReceived).toHaveBeenCalledWith(
      { urls: ["<all_urls>"], types: ["mainFrame", "subFrame"] },
      expect.any(Function),
    );
    expect(app.downloads).toHaveLength(0);
    expect(app.registerPreloadScript).not.toHaveBeenCalled();

    await app.configure(full);
    await app.configure(full);
    expect(app.registerPreloadScript).toHaveBeenCalledExactlyOnceWith({
      type: "frame",
      filePath: "/ghostery/preload.cjs",
    });

    await app.configure();
    expect(app.unregisterPreloadScript).toHaveBeenCalledExactlyOnceWith("full");
    expect(app.onBeforeRequest).toHaveBeenCalledTimes(1);
  } finally {
    app.quit();
  }
});

test("a stale engine blocks immediately and swaps after a single background refresh", async () => {
  const app = setup(oldBytes, stale());

  try {
    await app.configure();
    expect(app.check("old.example")).toEqual({ cancel: true });
    expect(app.bytes()).toEqual(oldBytes);
    await app.configure();
    await vi.waitFor(() => expect(app.downloads).toHaveLength(1));
    app.downloads[0]!.finish(Effect.succeed(newBytes));
    await vi.waitFor(() => expect(app.check("new.example")).toEqual({ cancel: true }));
    expect(app.check("old.example")).toEqual({});
    expect(app.bytes()).toEqual(newBytes);
    expect(app.onBeforeRequest).toHaveBeenCalledTimes(1);
    expect(app.onHeadersReceived).toHaveBeenCalledTimes(1);
  } finally {
    app.quit();
  }
});

test.each([
  ["missing", undefined],
  ["corrupt", new Uint8Array([0])],
] as const)("a %s cache starts unfiltered while the download is pending", async (_name, bytes) => {
  const app = setup(bytes);

  try {
    await app.configure();
    expect(app.status().enabled).toBe(false);
    await vi.waitFor(() => expect(app.downloads).toHaveLength(1));
    app.downloads[0]!.finish(Effect.succeed(newBytes));
    await vi.waitFor(() => expect(app.check("new.example")).toEqual({ cancel: true }));
  } finally {
    app.quit();
  }
});

test.each([
  ["offline", Effect.fail("offline" as const), false],
  ["invalid replacement bytes", Effect.succeed(new Uint8Array([0])), false],
  ["failed write", Effect.succeed(newBytes), true],
] as const)("%s leaves the stale cache and engine intact", async (_name, result, failedWrite) => {
  const app = setup(oldBytes, stale(), failedWrite);

  try {
    await app.configure();
    await vi.waitFor(() => expect(app.downloads).toHaveLength(1));
    app.downloads[0]!.finish(result);
    await vi.waitFor(() => expect(app.warning).toHaveBeenCalledTimes(1));
    await app.configure(full);
    expect(app.downloads).toHaveLength(1);
    expect(app.rename).not.toHaveBeenCalled();
    expect(app.bytes()).toEqual(oldBytes);
    expect(app.check("old.example")).toEqual({ cancel: true });
  } finally {
    app.quit();
  }
});

test("disable cancels the worker and quit removes hooks synchronously", async () => {
  const app = setup(oldBytes, stale());

  await app.configure(full);
  await vi.waitFor(() => expect(app.downloads).toHaveLength(1));
  const first = app.downloads[0]!;

  await app.configure(off);
  expect(first.cancelled).toBe(true);
  expect(app.check("old.example")).toBeUndefined();
  await app.configure(full);
  first.finish(Effect.succeed(newBytes));
  await vi.waitFor(() => expect(app.downloads).toHaveLength(2));
  expect(app.check("old.example")).toEqual({ cancel: true });
  expect(app.writeFile).not.toHaveBeenCalled();
  app.quit();
  expect(app.downloads[1]!.cancelled).toBe(true);
  expect(app.onBeforeRequest).toHaveBeenLastCalledWith(null);
  expect(app.onHeadersReceived).toHaveBeenLastCalledWith(null);
  expect(app.unregisterPreloadScript).toHaveBeenCalledTimes(2);
});
