import { Effect, Exit, Scope } from "effect";
import { mount, unmount } from "svelte";
import type { ChildRequest, Surface } from "../../shared/schema/surface";
import { injectUserCss } from "../../shared/inject-css";

const components = {
  overlay: () => import("../../overlay/App.svelte"),
  palette: () => import("../../palette/App.svelte"),
  setup: () => import("../../setup/App.svelte"),
};

interface Child {
  readonly id: number;
  readonly window: Window;
  readonly scope: Scope.Closeable;
  document?: Document;
}

export class ChildDocuments {
  readonly #children = new Map<Surface, Child>();
  #css = "";

  constructor(readonly scope: Scope.Scope) {}

  open({ surface, id, url, frameName }: ChildRequest): boolean {
    const child = window.open(url, frameName);

    if (!child) return false;
    const scope = Scope.forkUnsafe(this.scope);
    this.#children.set(surface, { id, window: child, scope });
    Effect.runSync(
      Scope.addFinalizer(
        scope,
        Effect.sync(() => {
          if (this.#children.get(surface)?.id === id) this.#children.delete(surface);
        }),
      ),
    );

    return true;
  }

  async mount({ surface, id, url }: ChildRequest): Promise<boolean> {
    const child = this.#children.get(surface);

    if (!child || child.id !== id) return false;
    const component = await components[surface]();

    if (
      this.#children.get(surface) !== child ||
      child.window.closed ||
      child.window.location.href !== url
    )
      return false;
    const doc = child.window.document;
    const target = doc.getElementById(surface);

    if (!target) return false;
    child.document = doc;
    injectUserCss(this.#css, doc);
    const instance = mount(component.default, { target });

    Effect.runSync(
      Scope.addFinalizer(
        child.scope,
        Effect.sync(() => {
          void unmount(instance);
        }),
      ),
    );

    return true;
  }

  forget({ surface, id }: ChildRequest): void {
    const child = this.#children.get(surface);

    if (child?.id === id) Effect.runSync(Scope.close(child.scope, Exit.void));
  }

  applyCss(css: string): void {
    this.#css = css;
    injectUserCss(css);

    for (const child of this.#children.values()) {
      if (child.document && !child.window.closed) injectUserCss(css, child.document);
    }
  }
}
