import { join } from "node:path";
import type { WebContents } from "electron";
import { PRELOAD_WORLD } from "../../shared/page-channel";
import { type PageCommand, PageEvent, type PageFeature, PageIntent } from "../../shared/rpc/page";
import type { ContextMenuState } from "../../shared/schema/context-menu";
import { logError, readText } from "../platform";

const scripts = new Map<PageFeature, Promise<string>>();
const names = { hints: "kvistHints", menu: "kvistMenu" } satisfies Record<PageFeature, string>;

function script(feature: PageFeature): Promise<string> {
  const cached = scripts.get(feature);

  if (cached !== undefined) return cached;

  const loading = readText(join(import.meta.dirname, `../preload/${feature}.js`)).catch((error) => {
    scripts.delete(feature);
    throw error;
  });

  scripts.set(feature, loading);

  return loading;
}

export async function installPageFeature(
  contents: WebContents,
  document: number,
  feature: PageFeature,
  current: () => boolean,
): Promise<boolean> {
  const source = await script(feature);

  if (!current()) return false;

  const installed = await contents.executeJavaScriptInIsolatedWorld(PRELOAD_WORLD, [
    {
      code: `(() => {
      const bridge = globalThis.__kvistPage;
      if (bridge?.document() !== ${document}) return false;
      ${source}
      bridge.install(${JSON.stringify(feature)}, ${names[feature]}.install);
      return true;
    })()`,
    },
  ]);

  return installed === true;
}

interface HintSession {
  readonly id: number;
  readonly keys: PageEvent[];
  shown: boolean;
  clicked: boolean;
}

interface MenuSession {
  readonly id: number;
  readonly menu: ContextMenuState;
  shown: boolean;
}

export class PageFeatures {
  readonly #post: (command: PageCommand) => void;
  readonly #report: (intent: PageIntent) => void;
  readonly #install: (feature: PageFeature) => Promise<boolean>;
  readonly #ready = new Set<PageFeature>();
  readonly #pending = new Map<PageFeature, Promise<boolean>>();
  #session = 0;
  #hints: HintSession | undefined;
  #menu: MenuSession | undefined;
  #closed = false;

  constructor(
    post: (command: PageCommand) => void,
    report: (intent: PageIntent) => void,
    install: (feature: PageFeature) => Promise<boolean>,
  ) {
    this.#post = post;
    this.#report = report;
    this.#install = install;
  }

  get busy(): ReadonlyArray<string> {
    return [...this.#pending.keys()];
  }

  #whenReady(feature: PageFeature, use: (ready: boolean) => void): void {
    if (this.#ready.has(feature)) return use(true);
    let pending = this.#pending.get(feature);

    if (pending === undefined) {
      pending = this.#install(feature)
        .catch((error) => {
          if (!this.#closed) logError(`could not load page ${feature}`, error);

          return false;
        })
        .then((ready) => {
          this.#pending.delete(feature);

          if (ready && !this.#closed) this.#ready.add(feature);

          return ready;
        });
      this.#pending.set(feature, pending);
    }

    void pending.then((ready) => {
      if (!this.#closed) use(ready);
    });
  }

  #hideHints(): void {
    const previous = this.#hints;

    this.#hints = undefined;

    if (previous?.shown) this.#post({ event: PageEvent.cases.HintsHidden.make({}) });
  }

  #showHints(event: PageEvent): void {
    this.#hideHints();
    const hints: HintSession = { id: ++this.#session, keys: [], shown: false, clicked: false };

    this.#hints = hints;
    this.#whenReady("hints", (ready) => {
      if (this.#hints !== hints) return;

      if (!ready) {
        this.#hints = undefined;
        this.#report(PageIntent.cases.HintsEnded.make({ session: hints.id }));

        return;
      }

      hints.shown = true;
      this.#post({ event, session: hints.id });

      for (const key of hints.keys.splice(0)) this.#post({ event: key, session: hints.id });
    });
  }

  #key(event: PageEvent): void {
    const hints = this.#hints;

    if (hints?.shown) this.#post({ event, session: hints.id });
    else if (hints !== undefined && hints.keys.length < 64) hints.keys.push(event);
  }

  #showMenu(event: Extract<PageEvent, { _tag: "ContextMenuChanged" }>): void {
    const previous = this.#menu;

    this.#menu = undefined;

    if (previous?.shown)
      this.#post({ event: PageEvent.cases.ContextMenuChanged.make({ menu: null }) });

    if (event.menu === null) return;
    const menu: MenuSession = { id: ++this.#session, menu: event.menu, shown: false };

    this.#menu = menu;
    this.#whenReady("menu", (ready) => {
      if (this.#menu !== menu) return;

      if (!ready) {
        this.#menu = undefined;
        this.#report(PageIntent.cases.ContextMenuPicked.make({ id: null, session: menu.id }));

        return;
      }

      menu.shown = true;
      this.#post({ event, session: menu.id });
    });
  }

  send(event: PageEvent): void {
    PageEvent.match(event, {
      HintsShown: (show) => this.#showHints(show),
      HintKeyPressed: (key) => this.#key(key),
      HintsHidden: () => this.#hideHints(),
      ContextMenuChanged: (menu) => this.#showMenu(menu),
      BlurRequested: (blur) => this.#post({ event: blur }),
      ScrollRequested: (scroll) => this.#post({ event: scroll }),
      TabUnloadCheckRequested: (check) => this.#post({ event: check }),
    });
  }

  accepts(intent: PageIntent): boolean {
    return PageIntent.match(intent, {
      HintClicked: ({ session }) => {
        const hints = this.#hints;

        if (!hints?.shown || hints.id !== session || hints.clicked) return false;
        hints.clicked = true;

        return true;
      },
      HintsEnded: ({ session }) => {
        if (!this.#hints?.shown || this.#hints.id !== session) return false;
        this.#hints = undefined;

        return true;
      },
      ContextMenuPicked: ({ id, session }) => {
        const menu = this.#menu;

        if (!menu?.shown || menu.id !== session) return false;

        if (
          id !== null &&
          !menu.menu.items.some((item) => item.type === "item" && item.enabled && item.id === id)
        )
          return false;
        this.#menu = undefined;

        return true;
      },
      EditableChanged: () => true,
      EditsChanged: () => true,
      TabUnloadChecked: () => true,
      PageBatchApplied: () => false,
    });
  }

  close(): void {
    this.#closed = true;
    this.#pending.clear();
    const hints = this.#hints;
    const menu = this.#menu;

    this.#hints = undefined;
    this.#menu = undefined;

    if (hints) this.#report(PageIntent.cases.HintsEnded.make({ session: hints.id }));

    if (menu) this.#report(PageIntent.cases.ContextMenuPicked.make({ id: null, session: menu.id }));
  }
}
