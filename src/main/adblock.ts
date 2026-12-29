import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { ElectronBlocker } from "@ghostery/adblocker-electron";
import type { IpcMain, Session, WebContents, WebFrameMain } from "electron";
import { Context, Effect, Exit, Fiber, FileSystem, Layer, Option, Schema, Scope } from "effect";
import { parse } from "tldts-experimental";
import type { Settings } from "../shared/config";
import type { AdblockStatus } from "./agent/protocol";
import { logError } from "./platform";
import { ReplaceableStylesheet } from "./stylesheet";

type AdblockSettings = Pick<Settings, "adblock" | "adblockCosmetics">;

type Engine = { readonly blocker: ElectronBlocker; readonly hash: string | null };

const MAX_ENGINE_AGE = 24 * 60 * 60 * 1000;
const INJECT_COSMETICS = "@ghostery/adblocker/inject-cosmetic-filters";
const OBSERVE_DOM = "@ghostery/adblocker/is-mutation-observer-enabled";
const DOM_FEATURE_LIMIT = 32_768;

const FeatureList = Schema.mutable(
  Schema.Array(Schema.String.check(Schema.isMaxLength(4096))).check(
    Schema.isMaxLength(DOM_FEATURE_LIMIT),
  ),
);

const DomFeatures = Schema.Struct({
  type: Schema.Literal("features"),
  classes: FeatureList,
  hrefs: FeatureList,
  ids: FeatureList,
});

const decodeFeatures = Schema.decodeUnknownOption(DomFeatures);

type FullDocument = {
  readonly frame: WebFrameMain;
  readonly epoch: Scope.Closeable;
  readonly classes: Set<string>;
  readonly hrefs: Set<string>;
  readonly ids: Set<string>;
  readonly rules: Set<string>;
};

type FullDocuments = WeakMap<WebContents, FullDocument>;

class RefreshFailed extends Schema.TaggedError<RefreshFailed>()("RefreshFailed", {
  message: Schema.String,
}) {}

const refreshBytes = Effect.scoped(
  Effect.gen(function* () {
    const worker = yield* Effect.acquireRelease(
      Effect.try(() => new Worker(join(import.meta.dirname, "adblock-refresh.js"))),
      (worker) =>
        Effect.sync(() => {
          void worker.terminate().catch(logFailure("could not stop ad-block refresh"));
        }),
    );

    return yield* Effect.callback<Uint8Array, RefreshFailed>((resume) => {
      const fail = (message: string) => resume(Effect.fail(new RefreshFailed({ message })));

      worker.once("message", (bytes: Uint8Array) => {
        if (bytes instanceof Uint8Array) resume(Effect.succeed(bytes));
        else fail("ad-block refresh did not send engine bytes");
      });
      worker.once("error", (error) => fail(error.message));
      worker.once("exit", (code) => fail(`ad-block refresh exited without an engine (${code})`));
    });
  }),
);

interface AdblockEnvironment<E> {
  readonly path: string;
  readonly session: () => Pick<
    Session,
    "webRequest" | "registerPreloadScript" | "unregisterPreloadScript"
  >;
  readonly ipc: Pick<IpcMain, "handle" | "removeHandler">;
  readonly frame: (processId: number, routingId: number) => WebFrameMain | undefined;
  readonly preload: string;
  readonly download?: Effect.Effect<Uint8Array, E>;
  readonly probe?: {
    readonly timedCall: typeof import("./agent/perf").timedCall;
    readonly count: (name: string) => void;
  };
}

/**
 * A rejection reason is `unknown` by nature, and all one of these failures
 * needs is a log line.
 */
const logFailure =
  (what: string) =>
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- rejection reasons are unknown; they are only logged
  (error: unknown): void =>
    logError(what, error);

/** User origin lets a hiding rule beat the page’s own !important. */
const urlSheet = new ReplaceableStylesheet("user", "kvist: could not apply hiding rules:");
const domSheet = new ReplaceableStylesheet("user", "kvist: could not apply DOM hiding rules:");

/** Wrap each scriptlet to stop its top-level declarations colliding with other scriptlets. */
function runScriptlet(frame: WebFrameMain, script: string): void {
  frame
    .executeJavaScript(`(function(){${script}\n})();undefined`, true)
    .catch(logFailure("kvist: scriptlet failed:"));
}

const matchCosmetics = (
  engine: ElectronBlocker,
  options: Parameters<ElectronBlocker["getCosmeticsFilters"]>[0],
) => engine.getCosmeticsFilters(options);

const isWebUrl = (url: string): boolean => /^https?:\/\//i.test(url);

function domCss(
  blocker: ElectronBlocker,
  url: string,
  features: Pick<typeof DomFeatures.Type, "classes" | "hrefs" | "ids">,
  match: typeof matchCosmetics,
): string {
  const parsed = parse(url);

  const { active, styles } = match(blocker, {
    domain: parsed.domain ?? "",
    hostname: parsed.hostname ?? "",
    url,
    ...features,
    getBaseRules: false,
    getInjectionRules: false,
    getExtendedRules: false,
    getRulesFromHostname: false,
    getRulesFromDOM: true,
  });

  return active ? styles : "";
}

function rememberFeatures(known: Set<string>, values: readonly string[]): void {
  for (const value of values) {
    if (known.size >= DOM_FEATURE_LIMIT) break;
    known.add(value);
  }
}

function updateDomSheet(
  contents: WebContents,
  doc: FullDocument,
  css: string,
  current: () => boolean,
): void {
  if (css) doc.rules.add(css);

  domSheet.replace(contents, [...doc.rules].join("\n"), current);
}

function replaceFrameSheet(frame: WebFrameMain, url: string, css: string): void {
  // WebFrameMain has no insertCSS API. Keep author-level styles in the child, never its parent.
  const code = `(() => {
    if (location.href !== ${JSON.stringify(url)}) return;
    const key = Symbol.for("kvist.adblock.sheet");
    const previous = document[key];
    const sheets = document.adoptedStyleSheets.filter(sheet => sheet !== previous);
    const css = ${JSON.stringify(css)};
    if (css) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      sheets.push(sheet);
      document[key] = sheet;
    } else {
      delete document[key];
    }
    document.adoptedStyleSheets = sheets;
  })();`;

  void frame.executeJavaScript(code).catch(logFailure("kvist: could not style child frame:"));
}

function watchCosmetics(
  contents: WebContents,
  active: () => ElectronBlocker | undefined,
  documents: FullDocuments,
  fullEpoch: () => Scope.Closeable | undefined,
  findFrame: AdblockEnvironment<never>["frame"],
  match: typeof matchCosmetics,
) {
  const revisions = new WeakMap<WebFrameMain, object>();
  const styledChildren = new WeakSet<WebFrameMain>();
  let watching = true;

  const navigate = (
    url: string,
    top: boolean,
    processId: number,
    routingId: number,
    commit: boolean,
  ) => {
    if (contents.isDestroyed()) return;

    const frame = findFrame(processId, routingId);

    if (!frame) return;

    const revision = {};
    const blocker = active();

    revisions.set(frame, revision);

    const current = () =>
      watching &&
      revisions.get(frame) === revision &&
      !contents.isDestroyed() &&
      !frame.isDestroyed() &&
      !frame.detached &&
      (top ? frame : frame.top) === contents.mainFrame &&
      frame.url === url;

    if (!current()) return;

    const epoch = fullEpoch();

    if (top && commit) {
      documents.delete(contents);

      if (epoch && isWebUrl(url)) {
        documents.set(contents, {
          frame,
          epoch,
          classes: new Set(),
          hrefs: new Set(),
          ids: new Set(),
          rules: new Set(),
        });
      }
    }

    if (!blocker || !isWebUrl(url)) return;

    const parsed = parse(url);

    const {
      active: matched,
      styles,
      scripts,
    } = match(blocker, {
      domain: parsed.domain ?? "",
      hostname: parsed.hostname ?? "",
      url,
      getBaseRules: true,
      getInjectionRules: top && commit,
      getExtendedRules: false,
      getRulesFromHostname: true,
      getRulesFromDOM: false,
    });

    const css = matched ? styles : "";

    if (top) {
      urlSheet.replace(contents, css, current);

      if (matched && commit) for (const script of scripts) runScriptlet(frame, script);

      if (!commit) {
        const doc = documents.get(contents);

        if (doc && doc.epoch === epoch && doc.frame === frame) {
          doc.rules.clear();

          const styles = domCss(
            blocker,
            url,
            { classes: [...doc.classes], hrefs: [...doc.hrefs], ids: [...doc.ids] },
            match,
          );

          updateDomSheet(contents, doc, styles, current);
        } else {
          domSheet.replace(contents, "", current);
        }
      }
    } else if (css || styledChildren.has(frame)) {
      if (css) styledChildren.add(frame);
      else styledChildren.delete(frame);

      replaceFrameSheet(frame, url, css);
    }
  };

  const commit = (
    _event: Electron.Event,
    url: string,
    _status: number,
    _statusText: string,
    top: boolean,
    processId: number,
    routingId: number,
  ) => {
    navigate(url, top, processId, routingId, true);
  };

  const inPage = (
    _event: Electron.Event,
    url: string,
    top: boolean,
    processId: number,
    routingId: number,
  ) => {
    navigate(url, top, processId, routingId, false);
  };

  return Effect.acquireRelease(
    Effect.sync(() => {
      contents.on("did-frame-navigate", commit);
      contents.on("did-navigate-in-page", inPage);
    }),
    () =>
      Effect.sync(() => {
        watching = false;
        documents.delete(contents);
        contents.off("did-frame-navigate", commit);
        contents.off("did-navigate-in-page", inPage);
      }),
  );
}

function watchRequests(requests: Electron.WebRequest, active: () => ElectronBlocker | undefined) {
  return Effect.acquireRelease(
    Effect.sync(() => {
      requests.onBeforeRequest({ urls: ["<all_urls>"] }, (details, reply) => {
        const blocker = active();

        if (blocker) blocker.onBeforeRequest(details, reply);
        else reply({});
      });
      requests.onHeadersReceived(
        { urls: ["<all_urls>"], types: ["mainFrame", "subFrame"] },
        (details, reply) => {
          const blocker = active();

          if (blocker) blocker.onHeadersReceived(details, reply);
          else reply({});
        },
      );
    }),
    () =>
      Effect.sync(() => {
        requests.onBeforeRequest(null);
        requests.onHeadersReceived(null);
      }),
  );
}

function timeRequests(
  instance: ElectronBlocker,
  { timedCall, count }: NonNullable<AdblockEnvironment<never>["probe"]>,
): void {
  const beforeRequest = instance.onBeforeRequest;

  instance.onBeforeRequest = timedCall("adblock.beforeRequest", (details, callback) =>
    beforeRequest(details, (response) => {
      if (response.cancel === true || response.redirectURL !== undefined) count("adblock.blocked");
      callback(response);
    }),
  );
  instance.onHeadersReceived = timedCall("adblock.headersReceived", instance.onHeadersReceived);
}

export class Adblock extends Context.Service<
  Adblock,
  {
    readonly configure: (settings: AdblockSettings) => Effect.Effect<void>;
    readonly status: () => AdblockStatus;
    readonly watch: (contents: WebContents) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("kvist/Adblock") {
  static layer<E>(env: AdblockEnvironment<E>) {
    const { path, probe, ipc } = env;
    const match = probe?.timedCall("adblock.cosmetics", matchCosmetics) ?? matchCosmetics;

    const decodeEngine = (bytes: Uint8Array): Engine => {
      const blocker = ElectronBlocker.deserialize(bytes);

      if (probe) timeRequests(blocker, probe);

      return { blocker, hash: probe ? createHash("sha256").update(bytes).digest("hex") : null };
    };

    return Layer.effect(
      Adblock,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        let engine: Engine | undefined;
        let networkScope: Scope.Closeable | undefined;
        let fullScope: Scope.Closeable | undefined;
        let ipcInstalled = false;
        const documents: FullDocuments = new WeakMap();
        let modified = 0;
        let activation: symbol | undefined;
        let refreshing: Fiber.Fiber<void> | undefined;
        const scope = yield* Effect.scope;

        const active = () => (activation && networkScope ? engine : undefined);

        const ensureHooks = Effect.gen(function* () {
          if (networkScope) return;

          const attached = yield* Scope.fork(scope);

          yield* Scope.provide(attached)(
            watchRequests(env.session().webRequest, () => active()?.blocker),
          );
          networkScope = attached;
        });

        const currentDocument = (event: Electron.IpcMainInvokeEvent) => {
          const { sender, senderFrame } = event;
          const doc = documents.get(sender);

          return doc &&
            doc.epoch === fullScope &&
            !sender.isDestroyed() &&
            senderFrame === doc.frame &&
            !senderFrame.isDestroyed() &&
            !senderFrame.detached &&
            senderFrame === sender.mainFrame &&
            isWebUrl(senderFrame.url)
            ? doc
            : undefined;
        };

        const watchDom = Effect.acquireRelease(
          Effect.sync(() => {
            ipc.handle(
              OBSERVE_DOM,
              (event) =>
                currentDocument(event) !== undefined &&
                (active()?.blocker.config.enableMutationObserver ?? true),
            );
            ipc.handle(INJECT_COSMETICS, (event, url, payload) => {
              const doc = currentDocument(event);
              const blocker = active()?.blocker;

              if (!doc || !blocker || doc.frame.url !== url || payload === undefined) return;

              Option.match(decodeFeatures(payload), {
                onNone: () => {},
                onSome: (features) => {
                  rememberFeatures(doc.classes, features.classes);
                  rememberFeatures(doc.hrefs, features.hrefs);
                  rememberFeatures(doc.ids, features.ids);
                  const css = domCss(blocker, url, features, match);

                  if (!css || doc.rules.has(css)) return;

                  updateDomSheet(
                    event.sender,
                    doc,
                    css,
                    () => currentDocument(event) === doc && doc.frame.url === url,
                  );
                },
              });
            });
          }),
          () =>
            Effect.sync(() => {
              ipc.removeHandler(OBSERVE_DOM);
              ipc.removeHandler(INJECT_COSMETICS);
            }),
        );

        const configureDom = (full: boolean) =>
          Effect.gen(function* () {
            if (full === (fullScope !== undefined)) return;

            if (fullScope) {
              const previous = fullScope;

              fullScope = undefined;
              yield* Scope.close(previous, Exit.void);

              return;
            }

            // A preload in an open page can still send updates after unregistration.
            if (!ipcInstalled) {
              yield* Scope.provide(scope)(watchDom);
              ipcInstalled = true;
            }

            const attached = yield* Scope.fork(scope);

            yield* Scope.provide(attached)(
              Effect.acquireRelease(
                Effect.sync(() =>
                  env.session().registerPreloadScript({ type: "frame", filePath: env.preload }),
                ),
                (id) => Effect.sync(() => env.session().unregisterPreloadScript(id)),
              ),
            );
            fullScope = attached;
          });

        const refresh = (current: symbol) =>
          Effect.gen(function* () {
            const bytes = yield* env.download ?? refreshBytes;

            if (current !== activation) return;

            const next = yield* Effect.try(() => decodeEngine(bytes));
            const temp = `${path}.${randomUUID()}.tmp`;

            yield* fs.writeFile(temp, bytes).pipe(
              Effect.andThen(() =>
                current === activation ? fs.rename(temp, path) : fs.remove(temp),
              ),
              Effect.tapError(() => Effect.ignore(fs.remove(temp))),
            );

            if (current !== activation) return;

            engine = next;
            modified = Date.now();
            yield* ensureHooks;
          }).pipe(
            Effect.catch((error) => Effect.logWarning("could not refresh ad-block lists", error)),
          );

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            activation = undefined;
            networkScope = undefined;
            fullScope = undefined;
          }),
        );

        return {
          configure: (settings) =>
            Effect.gen(function* () {
              yield* configureDom(settings.adblock && settings.adblockCosmetics === "full");

              if (!settings.adblock) {
                activation = undefined;

                if (networkScope) yield* Scope.close(networkScope, Exit.void);
                networkScope = undefined;

                if (refreshing) yield* Fiber.interrupt(refreshing);
                refreshing = undefined;

                return;
              }

              if (activation) return;

              const current = Symbol();
              activation = current;

              if (!engine) {
                modified = yield* fs.stat(path).pipe(
                  Effect.map(({ mtime }) => Option.getOrElse(Option.map(mtime, Number), () => 0)),
                  Effect.orElseSucceed(() => 0),
                );
                engine = yield* fs.readFile(path).pipe(
                  Effect.flatMap((bytes) => Effect.try(() => decodeEngine(bytes))),
                  Effect.orElseSucceed(() => undefined),
                );
              }

              if (current !== activation) return;

              if (engine) yield* ensureHooks;

              if (!engine || Date.now() - modified > MAX_ENGINE_AGE) {
                refreshing = yield* Effect.forkIn(refresh(current), scope);
              }
            }),
          status: () => ({ enabled: active() !== undefined, engineHash: active()?.hash ?? null }),
          watch: (contents) =>
            watchCosmetics(
              contents,
              () => active()?.blocker,
              documents,
              () => fullScope,
              env.frame,
              match,
            ),
        };
      }),
    );
  }
}
