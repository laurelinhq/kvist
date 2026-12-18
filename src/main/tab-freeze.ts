import type { WebContents } from "electron";
import { Effect, Exit, Scope } from "effect";

type Page = Pick<
  WebContents,
  "debugger" | "isDevToolsOpened" | "isDestroyed" | "setBackgroundThrottling"
>;

export class TabFreeze {
  readonly #page: Page;
  readonly #shareAgent: boolean;
  readonly #thawed: (resumed: boolean) => void;
  readonly #scope: Scope.Scope;
  #session: Scope.Closeable | undefined;
  #disposed = false;
  #wanted = false;
  #frozen = false;
  #pending = Promise.resolve();

  constructor(
    page: Page,
    shareAgent: boolean,
    thawed: (resumed: boolean) => void,
    scope: Scope.Scope,
  ) {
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

  #closeSession(): void {
    const session = this.#session;
    this.#session = undefined;

    if (session) Effect.runSync(Scope.close(session, Exit.void));
  }

  #alive(): boolean {
    return !this.#disposed && !this.#page.isDestroyed();
  }

  async #apply(frozen: boolean): Promise<void> {
    if (!this.#alive() || this.#wanted !== frozen) return;
    const client = this.#page.debugger;

    try {
      if (this.#session && !client.isAttached()) this.#closeSession();

      if (frozen && !this.#frozen) {
        if (!this.#page.isDevToolsOpened() && this.#attach()) {
          await client.sendCommand("Page.setWebLifecycleState", { state: "frozen" });
          this.#frozen = true;
        }
      } else if (!frozen && this.#frozen && this.#attach()) {
        const resume = async () =>
          client.sendCommand("Page.setWebLifecycleState", { state: "active" });

        await resume().catch(async () => {
          if (this.#alive()) await resume();
        });

        if (this.#alive()) this.#frozen = false;
      }
    } catch {
      // A rejected resume does not tell us the page is running again.
    } finally {
      if (!this.#frozen) this.#closeSession();
    }

    if (!this.#alive()) return;

    if (!this.#frozen) this.#thawed(true);
    else if (!frozen) this.#thawed(false);
  }

  get suspended(): boolean {
    return this.#wanted || this.#frozen;
  }

  set(frozen: boolean): Promise<void> {
    this.#wanted = frozen;
    this.#pending = this.#pending.then(() => this.#apply(frozen));

    return this.#pending;
  }
}
