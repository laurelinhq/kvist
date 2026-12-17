import type { WebContents } from "electron";

type Page = Pick<
  WebContents,
  "debugger" | "isDevToolsOpened" | "isDestroyed" | "setBackgroundThrottling"
>;

export class TabFreeze {
  readonly #page: Page;
  readonly #shareAgent: boolean;
  readonly #thawed: () => void;
  #owned = false;
  #disposed = false;
  #wanted = false;
  #pending = Promise.resolve();

  constructor(page: Page, shareAgent: boolean, thawed: () => void) {
    this.#page = page;
    this.#shareAgent = shareAgent;
    this.#thawed = thawed;
  }

  set(frozen: boolean): Promise<void> {
    this.#wanted = frozen;
    this.#pending = this.#pending.then(async () => {
      if (this.#disposed || this.#page.isDestroyed() || this.#wanted !== frozen) return;
      const client = this.#page.debugger;

      try {
        if (
          frozen &&
          (this.#page.isDevToolsOpened() ||
            (client.isAttached() && !this.#owned && !this.#shareAgent))
        ) {
          this.#thawed();

          return;
        }

        if (!frozen && client.isAttached() && !this.#owned && !this.#shareAgent) return;

        if (!client.isAttached()) {
          client.attach("1.3");
          this.#owned = true;
        }

        if (frozen) {
          client.off("detach", this.#detached);
          client.once("detach", this.#detached);

          if (this.#shareAgent) this.#page.setBackgroundThrottling(true);
        }

        if (frozen) await client.sendCommand("Page.setWebLifecycleState", { state: "frozen" });
        else {
          const resume = () => client.sendCommand("Page.setWebLifecycleState", { state: "active" });
          await resume().catch(() =>
            this.#disposed || this.#page.isDestroyed() ? undefined : resume(),
          );
        }

        if (!frozen) this.#release();
      } catch {
        this.#release();

        if (!this.#disposed && this.#wanted === frozen) this.#thawed();
      }
    });

    return this.#pending;
  }

  #detached = () => {
    this.#owned = false;

    if (this.#disposed || this.#page.isDestroyed()) return;
    this.#thawed();
    void this.set(false);
  };

  #release() {
    if (this.#page.isDestroyed()) return;
    const client = this.#page.debugger;
    client.off("detach", this.#detached);

    if (this.#shareAgent) this.#page.setBackgroundThrottling(false);

    if (this.#owned && client.isAttached()) client.detach();
    this.#owned = false;
  }

  dispose(): void {
    this.#disposed = true;
    this.#release();
  }
}
