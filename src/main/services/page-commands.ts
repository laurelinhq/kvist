import { Effect } from "effect";
import { type PageBatch, type PageCommand, PageEvent } from "../../shared/rpc/page";

function later(delay: number, run: () => void): () => void {
  const fiber = Effect.runFork(Effect.sleep(delay).pipe(Effect.andThen(Effect.sync(run))));

  return () => fiber.interruptUnsafe();
}

export class PageCommands {
  readonly #post: (batch: PageBatch) => void;
  readonly #later: typeof later;
  readonly #queued: PageCommand[] = [];
  #batch = 0;
  #inFlight: number | undefined;
  #cancel: (() => void) | undefined;

  constructor(post: (batch: PageBatch) => void, schedule = later) {
    this.#post = post;
    this.#later = schedule;
  }

  get busy(): ReadonlyArray<string> {
    return this.#inFlight === undefined && this.#queued.length === 0 ? [] : ["PageCommands"];
  }

  send(command: PageCommand): void {
    const { event } = command;

    // Menu dismissal and the unload deadline must not wait for a scroll reply.
    if (
      PageEvent.guards.TabUnloadCheckRequested(event) ||
      PageEvent.guards.ContextMenuChanged(event)
    ) {
      this.#post({ commands: [command] });

      return;
    }

    this.#queued.push(command);

    if (this.#cancel === undefined) this.#flush();
  }

  #flush(): void {
    const commands = this.#queued.splice(0);

    if (commands.length === 0) return;

    if (!commands.some(({ event }) => PageEvent.guards.ScrollRequested(event))) {
      this.#post({ commands });

      return;
    }

    const batch = ++this.#batch;

    this.#inFlight = batch;
    this.#cancel = this.#later(1000, () => {
      this.#cancel = undefined;
      this.#inFlight = undefined;
      this.#flush();
    });
    this.#post({ commands, batch });
  }

  applied(batch: number): void {
    if (this.#inFlight !== batch) return;
    this.#inFlight = undefined;
    this.#cancel?.();
    // Let key events already on their way to main join the next batch.
    this.#cancel = this.#later(4, () => {
      this.#cancel = undefined;
      this.#flush();
    });
  }

  close(): void {
    this.#cancel?.();
    this.#cancel = undefined;
    this.#inFlight = undefined;
    this.#queued.length = 0;
  }
}
