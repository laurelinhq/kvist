import { Effect, Queue, Stream } from "effect";

export class EventLink<E extends { readonly _tag: string }> {
  readonly #subscribers = new Set<(event: E) => void>();
  readonly #latest = new Map<string, E>();
  readonly #state: ReadonlySet<string>;

  constructor(
    state: ReadonlyArray<E["_tag"]>,
    readonly snapshot: () => E,
  ) {
    this.#state = new Set(state);
  }

  publish(event: E): void {
    if (this.#state.has(event._tag)) this.#latest.set(event._tag, event);

    for (const send of this.#subscribers) send(event);
  }

  readonly stream: Stream.Stream<E> = Stream.callback(
    (queue) => {
      const send = (event: E) => Queue.offerUnsafe(queue, event);

      // No yield between subscribing and taking the snapshot: a patch must be
      // either in the snapshot or after it, never both.
      return Effect.acquireRelease(
        Effect.sync(() => {
          const snapshot = this.snapshot();
          this.#subscribers.add(send);
          send(snapshot);

          for (const event of this.#latest.values()) send(event);
        }),
        () => Effect.sync(() => this.#subscribers.delete(send)),
      );
    },
    { bufferSize: Number.POSITIVE_INFINITY },
  );
}
