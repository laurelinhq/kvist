import { webContents, WebContentsView, type WebContents } from "electron";
import { Effect, Exit, type Fiber, Scope } from "effect";
import type { ChildRequest, Surface } from "../../shared/schema/surface";
import { emulatePerfDocumentFocus } from "../agent/mode";
import { HIDDEN, OverlaySlot, type Presentation } from "../overlay-host";
import type { ChromeEvent } from "../../shared/rpc/chrome";
import { chromeEvent } from "../links";
import type { ViewStack } from "../view-stack";
import { ChildRequests } from "./child-request";
import { documentUrl } from "./documents";

interface Slot {
  readonly request: ChildRequest;
  readonly scope: Scope.Closeable;
  view?: WebContentsView;
  deadline?: Fiber.Fiber<void>;
}

export interface ChildHooks {
  readonly publish: (event: ChromeEvent) => void;
  readonly lost: (surface: Surface) => void;
  readonly attached: (surface: Surface, contents: WebContents, current: () => boolean) => void;
}

export class ChildViews {
  readonly #requests = new ChildRequests();
  readonly #slots = new Map<Surface, Slot>();
  readonly #scope: Scope.Scope;

  readonly #desired = new Map<Surface, Presentation | null>();
  readonly #hosts = new Map<Surface, OverlaySlot>();
  #connected = false;

  constructor(
    chrome: WebContents,
    stack: ViewStack,
    scope: Scope.Scope,
    readonly hooks: ChildHooks,
  ) {
    this.#scope = scope;
    chrome.setWindowOpenHandler((details) => {
      if (chrome.getURL() !== documentUrl("index")) return { action: "deny" };
      const request = this.#requests.take(details);
      const slot = request && this.#slots.get(request.surface);

      if (!slot || slot.request !== request || slot.view) return { action: "deny" };

      return {
        action: "allow",
        createWindow: (options) => {
          // Electron 45 supplies webContents here but omits it from BrowserWindowConstructorOptions.
          const supplied = "webContents" in options ? options.webContents : undefined;
          const contents = webContents.getAllWebContents().find((wc) => wc === supplied);

          if (!contents) throw new Error("Electron did not supply the child webContents");
          const view = new WebContentsView({ webContents: contents });
          slot.view = view;
          view.setBackgroundColor("#00000000");
          view.setVisible(false);
          view.setBounds(HIDDEN);
          contents.setWindowOpenHandler(() => ({ action: "deny" }));
          contents.on("will-navigate", (event, url) => {
            if (contents.getURL() || url !== request.url) event.preventDefault();
          });
          contents.on("will-redirect", (event) => event.preventDefault());

          const current = () =>
            this.#connected &&
            this.#slots.get(request.surface) === slot &&
            !contents.isDestroyed() &&
            !contents.isCrashed();

          contents.once("did-finish-load", () => {
            if (!current()) return;

            if (
              contents.getURL() !== request.url ||
              contents.getOSProcessId() <= 0 ||
              contents.getOSProcessId() !== chrome.getOSProcessId()
            ) {
              this.#fail(request);

              return;
            }

            void emulatePerfDocumentFocus(contents);
            hooks.publish(chromeEvent.ChildLoaded({ request }));
          });
          hooks.attached(request.surface, contents, current);

          const retire = () => {
            if (!chrome.isDestroyed() && !chrome.isCrashed()) this.#fail(request);
          };

          contents.once("destroyed", retire);
          contents.once("did-fail-load", retire);
          Effect.runSync(
            Scope.addFinalizer(
              slot.scope,
              Effect.sync(() => {
                contents.off("destroyed", retire);
                contents.off("did-fail-load", retire);
                stack.remove(view);

                if (!contents.isDestroyed()) contents.close();
              }),
            ),
          );
          stack.addOverlay(view);

          return contents;
        },
      };
    });
  }

  render(surface: Surface, desired: Presentation | null): void {
    this.#desired.set(surface, desired);

    if (!this.#connected) return;
    let host = this.#hosts.get(surface);

    if (!host) {
      host = new OverlaySlot(() => this.#request(surface));
      this.#hosts.set(surface, host);
    }

    host.render(desired);
  }

  connect(): void {
    this.#connected = true;

    for (const [surface, desired] of this.#desired) this.render(surface, desired);
  }

  disconnect(): void {
    this.#connected = false;

    for (const [surface, slot] of this.#slots) this.#retire(surface, slot.request.id);
  }

  prepared(surface: Surface, id: number, ready: boolean): void {
    const slot = this.#slots.get(surface);

    if (slot?.request.id !== id || !slot.deadline) return;

    if (!ready || !slot.view) {
      this.#fail(slot.request);

      return;
    }

    slot.deadline.interruptUnsafe();
    delete slot.deadline;
    this.#hosts.get(surface)?.ready(id, slot.view);
  }

  #request(surface: Surface): number {
    const scope = Scope.forkUnsafe(this.#scope);
    const request = this.#requests.issue(surface, documentUrl(surface));

    const slot: Slot = { request, scope };
    this.#slots.set(surface, slot);
    Effect.runSync(
      Scope.addFinalizer(
        scope,
        Effect.sync(() => {
          slot.deadline?.interruptUnsafe();
          this.#requests.cancel(request);

          if (this.#slots.get(surface) === slot) this.#slots.delete(surface);
          this.#hosts.get(surface)?.retire(request.id);

          if (this.#connected) this.hooks.publish(chromeEvent.ChildRetired({ request }));
        }),
      ),
    );

    slot.deadline = Effect.runSync(
      Effect.sleep("10 seconds").pipe(
        Effect.andThen(
          Effect.sync(() => {
            delete slot.deadline;
            this.#fail(request);
          }),
        ),
        Effect.forkScoped,
        Scope.provide(this.#scope),
      ),
    );
    this.hooks.publish(chromeEvent.ChildRequested({ request }));

    return request.id;
  }

  #fail({ surface, id }: ChildRequest): void {
    if (this.#slots.get(surface)?.request.id !== id) return;
    this.#retire(surface, id);

    if (this.#connected && this.#desired.get(surface)) this.hooks.lost(surface);
  }

  #retire(surface: Surface, id: number): void {
    const slot = this.#slots.get(surface);

    if (slot?.request.id !== id) return;
    this.#slots.delete(surface);
    Effect.runSync(Scope.close(slot.scope, Exit.void));
  }
}
