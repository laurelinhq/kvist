import type { WebContents } from "electron";
import { Effect, Exit, Scope } from "effect";

type Page = Pick<
  WebContents,
  "debugger" | "isDevToolsOpened" | "isDestroyed" | "setBackgroundThrottling"
>;

export class TabFreeze {
  readonly #page: Page;
  readonly #shareAgent: boolean;
  readonly #thawed: () => void;
  readonly #scope: Scope.Scope;
  #session: Scope.Closeable | undefined;
  #disposed = false;
  #wanted = false;
  #pending = Promise.resolve();

  constructor(page: Page, shareAgent: boolean, thawed: () => void, scope: Scope.Scope) {
    this.#page = page;
    this.#shareAgent = shareAgent;
    this.#thawed = thawed;
    this.#scope = scope;
    Effect.runSync(
      Scope.addFinalizer(
        scope,
        Effect.sync(() => {
          this.#disposed = true;
        }),
      ),
    );
  }

  #attach(): boolean {
    if (this.#session) return true;
    const client = this.#page.debugger;
    const owned = !client.isAttached();

    if (!owned && !this.#shareAgent) return false;
    const session = Scope.forkUnsafe(this.#scope);
    this.#session = session;
    let detached = false;

    const onDetach = () => {
      detached = true;
      this.#session = undefined;
      Effect.runSync(Scope.close(session, Exit.void));

      if (this.#page.isDestroyed()) return;
      this.#thawed();
      void this.set(false);
    };

    const attachment = Effect.acquireRelease(
      Effect.sync(() => {
        if (owned) client.attach("1.3");
        client.once("detach", onDetach);
      }),
      () =>
        Effect.sync(() => {
          client.off("detach", onDetach);

          if (this.#page.isDestroyed()) return;

          if (this.#shareAgent) this.#page.setBackgroundThrottling(false);

          if (owned && !detached && client.isAttached()) client.detach();
        }),
    );

    Effect.runSync(Scope.provide(session)(attachment));

    if (this.#shareAgent) this.#page.setBackgroundThrottling(true);

    return true;
  }

  set(frozen: boolean): Promise<void> {
    this.#wanted = frozen;
    this.#pending = this.#pending.then(async () => {
      if (this.#disposed || this.#page.isDestroyed() || this.#wanted !== frozen) return;
      const client = this.#page.debugger;
      let keepSession = false;

      try {
        if (this.#session && !client.isAttached()) {
          Effect.runSync(Scope.close(this.#session, Exit.void));
          this.#session = undefined;
        }

        if ((frozen && this.#page.isDevToolsOpened()) || !this.#attach()) {
          this.#thawed();

          return;
        }

        if (frozen) {
          await client.sendCommand("Page.setWebLifecycleState", { state: "frozen" });
          keepSession = true;
        } else {
          const resume = () => client.sendCommand("Page.setWebLifecycleState", { state: "active" });
          await resume().catch(() =>
            this.#disposed || this.#page.isDestroyed() ? undefined : resume(),
          );
        }
      } catch {
        if (!this.#disposed && this.#wanted === frozen) this.#thawed();
      } finally {
        if (!keepSession && this.#session) {
          Effect.runSync(Scope.close(this.#session, Exit.void));
          this.#session = undefined;
        }
      }
    });

    return this.#pending;
  }
}
