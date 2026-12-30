import { Cause, Effect, Exit, FiberMap, FiberSet, PubSub, Stream } from "effect";
import type { Scope } from "effect";
import { type Program, type Tagged, type TaggedCases, tagsOf } from "./program";

/** The impure half: turns one Cmd into work, reporting back through `dispatch`. */
export type Interpret<Msg, Cmd, E, R> = (
  cmd: Cmd,
  dispatch: (msg: Msg) => void,
) => Effect.Effect<void, E, R>;

export interface Store<Model, Msg> {
  /** The model as it stands. Synchronous, for callers that must answer on the same tick. */
  readonly get: () => Model;
  /** Synchronous and re-entrant: a Msg raised mid-update is queued and handled in order. */
  readonly dispatch: (msg: Msg) => void;
  readonly subscribe: (
    publish: (model: Model, previous?: Model) => void,
  ) => Effect.Effect<void, never, Scope.Scope>;
  /** Every new model, starting with the current one. */
  readonly changes: Stream.Stream<Model>;
}

/** Follows one running Cmd for an observer. */
export interface CmdWatch<Msg> {
  readonly dispatched: (msg: Msg) => void;
  /** Runs once, however the Cmd ends: done, failed or interrupted. */
  readonly ended: (exit: Exit.Exit<void, unknown>) => void;
}

/**
 * Sees every Msg a store handles and every Cmd it starts. Dev tooling only:
 * a store without one runs exactly as before.
 */
export interface Observer<Model, Msg, Cmd> {
  readonly dispatched?: ((msg: Msg, elapsed: number) => void) | undefined;
  /**
   * `msg` is null for the program's init. `elapsed` is how long `update` took,
   * in milliseconds. Returns one watch per Cmd, in order.
   */
  readonly handled: (
    msg: Msg | null,
    before: Model,
    after: Model,
    cmds: ReadonlyArray<Cmd>,
    elapsed: number,
  ) => ReadonlyArray<CmdWatch<Msg>>;
}

/**
 * Runs a program. Cmds start on the same tick as the Msg that produced
 * them, on fibers owned by the store's scope; closing the scope interrupts
 * them and turns `dispatch` into a no-op.
 */
export const make = <Model, Msg, Cmd, E, R>(
  program: Program<Model, Msg, Cmd>,
  interpret: Interpret<Msg, Cmd, E, R>,
  observer?: Observer<Model, Msg, Cmd>,
): Effect.Effect<Store<Model, Msg>, never, R | Scope.Scope> =>
  Effect.gen(function* () {
    const runKeyed = yield* FiberMap.makeRuntime<R, string>();
    const runFree = yield* FiberSet.makeRuntime<R>();

    const models = yield* Effect.acquireRelease(PubSub.unbounded<Model>({ replay: 1 }), (pubsub) =>
      PubSub.shutdown(pubsub),
    );

    let model = program.init.model;
    let open = true;
    let draining = false;
    const pending: Msg[] = [];
    const listeners = new Set<(model: Model, previous?: Model) => void>();

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        open = false;
        listeners.clear();
      }),
    );

    const start = (cmd: Cmd, watch?: CmdWatch<Msg>): void => {
      let failure: Cause.Cause<unknown> | undefined;

      const send =
        watch === undefined
          ? dispatch
          : (msg: Msg) => {
              watch.dispatched(msg);
              dispatch(msg);
            };

      const work = interpret(cmd, send).pipe(
        Effect.catchCause((cause) => {
          if (Cause.hasInterruptsOnly(cause)) return Effect.void;
          failure = cause;

          return Effect.logError("command failed", cause);
        }),
      );

      const key = program.keyOf?.(cmd);
      const fiber = key === undefined ? runFree(work) : runKeyed(key, work);

      fiber.addObserver((exit) =>
        watch?.ended(failure === undefined ? exit : Exit.failCause(failure)),
      );
    };

    const observe = (
      msg: Msg | null,
      before: Model,
      cmds: ReadonlyArray<Cmd>,
      elapsed: number,
    ): ReadonlyArray<CmdWatch<Msg> | undefined> =>
      observer === undefined ? [] : observer.handled(msg, before, model, cmds, elapsed);

    // Read the clock only for an observer: a store without one runs exactly as before.
    const timed = (msg: Msg) => {
      if (observer === undefined) return { result: program.update(msg, model), elapsed: 0 };
      const started = performance.now();
      const result = program.update(msg, model);

      return { result, elapsed: performance.now() - started };
    };

    const drain = (started: Array<readonly [Cmd, CmdWatch<Msg> | undefined]>): void => {
      for (let msg = pending.shift(); msg !== undefined; msg = pending.shift()) {
        const before = model;
        const { result, elapsed } = timed(msg);

        model = result.model;
        pending.push(...result.msgs);

        const watches = observe(msg, before, result.cmds, elapsed);

        result.cmds.forEach((cmd, i) => started.push([cmd, watches[i]]));
      }
    };

    function dispatch(msg: Msg): void {
      if (!open) return;
      const started = observer?.dispatched && performance.now();
      pending.push(msg);

      if (draining) return;

      const cmds: Array<readonly [Cmd, CmdWatch<Msg> | undefined]> = [];
      draining = true;

      try {
        do {
          const before = model;
          drain(cmds);

          if (model === before) continue;
          PubSub.publishUnsafe(models, model);

          for (const publish of listeners) publish(model, before);
        } while (pending.length > 0);
      } catch (error) {
        // A throwing update is a bug; dropping the queue keeps one bad Msg
        // from poisoning every Msg after it.
        pending.length = 0;
        throw error;
      } finally {
        draining = false;
      }

      for (const [cmd, watch] of cmds) start(cmd, watch);

      if (started !== undefined) observer?.dispatched?.(msg, performance.now() - started);
    }

    PubSub.publishUnsafe(models, model);

    const initWatches = observe(null, model, program.init.cmds, 0);

    program.init.cmds.forEach((cmd, i) => start(cmd, initWatches[i]));

    for (const msg of program.init.msgs) dispatch(msg);

    return {
      get: () => model,
      dispatch,
      subscribe: (publish) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const listener = (next: Model, previous?: Model) => publish(next, previous);
            listeners.add(listener);

            return listener;
          }),
          (listener) => Effect.sync(() => listeners.delete(listener)),
        ).pipe(Effect.andThen(() => Effect.sync(() => publish(model)))),
      changes: Stream.fromPubSub(models),
    };
  });

/** One feature's interpreter, bound to the Cmd tags it owns. */
export interface CmdRoute<Msg, Cmd, E, R> {
  readonly tags: ReadonlySet<string>;
  readonly interpret: Interpret<Msg, Cmd, E, R>;
}

/**
 * Binds a feature's interpreter to its Cmds. The root routes each Cmd by tag,
 * so a feature interpreter only ever sees its own.
 */
export function interpreter<Owned extends Cmd, Cmd extends Tagged, Msg, E, R>(
  owned: TaggedCases<Owned>,
  interpret: Interpret<NoInfer<Msg>, Owned, E, R>,
): CmdRoute<Msg, Cmd, E, R> {
  const tags = tagsOf(owned);
  const owns = (cmd: Cmd): cmd is Owned => tags.has(cmd._tag);

  return {
    tags,
    interpret: (cmd, dispatch) => (owns(cmd) ? interpret(cmd, dispatch) : Effect.void),
  };
}

/** `interpreter` with the root's types fixed once. */
export function interpretersFor<Msg, Cmd extends Tagged, E, R>() {
  return <Owned extends Cmd, E2 extends E, R2 extends R>(
    owned: TaggedCases<Owned>,
    interpret: Interpret<Msg, Owned, E2, R2>,
  ): CmdRoute<Msg, Cmd, E, R> => interpreter<Owned, Cmd, Msg, E, R>(owned, interpret);
}

/** The root interpreter: each Cmd goes to the one feature that owns its tag. */
export function interpretAll<Msg, Cmd extends Tagged, E, R>(
  routes: ReadonlyArray<CmdRoute<Msg, Cmd, E, R>>,
): Interpret<Msg, Cmd, E, R> {
  const owners = new Map<string, CmdRoute<Msg, Cmd, E, R>>();

  for (const owner of routes) {
    for (const tag of owner.tags) {
      if (owners.has(tag)) throw new Error(`kvist: two features own the Cmd ${tag}`);
      owners.set(tag, owner);
    }
  }

  return (cmd, dispatch) => owners.get(cmd._tag)?.interpret(cmd, dispatch) ?? Effect.void;
}

/**
 * Waits for a later turn of the event loop. `Effect.sleep(0)` only yields to
 * Effect's scheduler, which can still land inside the event being handled;
 * focus handoffs need a real timer.
 */
export const nextTurn: Effect.Effect<void> = Effect.sleep("1 millis");
