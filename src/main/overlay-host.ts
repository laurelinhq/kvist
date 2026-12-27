import type { Rect } from "../shared/schema/browser";

export const HIDDEN = { x: 0, y: 0, width: 0, height: 0 };

export interface OverlayHost {
  setVisible(visible: boolean): void;
  setBounds(bounds: Rect): void;
  readonly webContents: { focus(): void };
}

export interface Presentation {
  readonly bounds: Rect;
  readonly focus?: number;
  readonly publish: () => void;
}

/** A child can finish mounting after the opening that requested it has gone away. */
export class OverlaySlot {
  #desired: Presentation | null = null;
  #host: OverlayHost | undefined;
  #focus: number | undefined;
  #id: number | undefined;

  constructor(readonly request: () => number) {}

  render(desired: Presentation | null): void {
    this.#desired = desired;

    if (desired && this.#id === undefined) this.#id = this.request();
    this.#apply();
  }

  ready(id: number, host: OverlayHost): void {
    if (id !== this.#id || this.#host) return;
    this.#host = host;
    this.#apply();
  }

  retire(id: number): void {
    if (id !== this.#id) return;
    this.#host = undefined;
    this.#id = undefined;
    this.#focus = undefined;
  }

  #apply(): void {
    const host = this.#host;
    const desired = this.#desired;

    if (!host) return;

    if (!desired || desired.bounds.height <= 0 || desired.bounds.width <= 0) {
      this.#focus = undefined;
      host.setVisible(false);
      host.setBounds(HIDDEN);

      return;
    }

    host.setBounds(desired.bounds);
    host.setVisible(true);
    desired.publish();

    if (desired.focus !== undefined && this.#focus !== desired.focus) {
      this.#focus = desired.focus;
      host.webContents.focus();
    }
  }
}
