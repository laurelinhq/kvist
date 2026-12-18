import type { WebContents } from "electron";
import { Context, Effect, Layer, type Scope } from "effect";
import type { PageContents } from "../page-host";

export class Activity {
  #downloads = 0;
  #permissions = 0;
  #document = 0;
  #media = 0;
  #capture = false;
  #dirty = false;
  #ready = false;
  #inspected = false;
  readonly #changed: (busy: boolean) => void;

  constructor(changed: (busy: boolean) => void) {
    this.#changed = changed;
  }

  get busy(): boolean {
    return (
      !this.#ready ||
      this.#dirty ||
      this.#capture ||
      this.#inspected ||
      this.#media > 0 ||
      this.#downloads > 0 ||
      this.#permissions > 0
    );
  }

  documentChanged(): void {
    this.#document++;
    this.#capture = false;
    this.#dirty = false;
    this.#ready = false;
    this.#media = 0;
    this.#changed(true);
  }

  edits(dirty: boolean): void {
    this.#ready = true;
    this.#dirty = dirty;
    this.#changed(this.busy);
  }

  inspected(open: boolean): void {
    this.#inspected = open;
    this.#changed(this.busy);
  }

  playback(playing: boolean): void {
    this.#media = Math.max(0, this.#media + (playing ? 1 : -1));
    this.#changed(this.busy);
  }

  download(): () => void {
    this.#downloads++;
    this.#changed(true);

    return () => {
      this.#downloads--;
      this.#changed(this.busy);
    };
  }

  permission(media: boolean): (allow: boolean) => void {
    const document = this.#document;

    this.#permissions++;
    this.#changed(true);

    return (allow) => {
      this.#permissions--;

      // Electron reports grants, not when the last microphone or camera track stops.
      if (media && allow && document === this.#document) this.#capture = true;
      this.#changed(this.busy);
    };
  }
}

export class TabActivity extends Context.Service<
  TabActivity,
  {
    readonly current: (contents: PageContents) => Activity | undefined;
    readonly watch: (
      contents: WebContents,
      changed: (busy: boolean) => void,
    ) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("kvist/TabActivity") {
  static layer = Layer.sync(TabActivity, () => {
    const views = new WeakMap<PageContents, Activity>();

    return {
      current: (contents) => views.get(contents),
      watch: (contents, changed) => {
        const activity = new Activity(changed);
        const reset = () => activity.documentChanged();
        const play = () => activity.playback(true);
        const pause = () => activity.playback(false);
        const inspect = () => activity.inspected(true);
        const resume = () => activity.inspected(false);

        return Effect.acquireRelease(
          Effect.sync(() => {
            views.set(contents, activity);
            contents.on("did-navigate", reset);
            contents.on("media-started-playing", play);
            contents.on("media-paused", pause);
            contents.on("devtools-opened", inspect);
            contents.on("devtools-closed", resume);
          }),
          () =>
            Effect.sync(() => {
              views.delete(contents);
              contents.off("did-navigate", reset);
              contents.off("media-started-playing", play);
              contents.off("media-paused", pause);
              contents.off("devtools-opened", inspect);
              contents.off("devtools-closed", resume);
            }),
        );
      },
    };
  });
}
