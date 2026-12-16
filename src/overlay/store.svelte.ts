import { Effect, Scope, Stream } from "effect";
import { injectUserCss } from "../shared/inject-css";
import { openClient, receivePort } from "../shared/rpc/client";
import { OverlayRpcs } from "../shared/rpc/overlay";
import type { Interpret } from "../shared/tea/store";
import { Cmd, type Model, Msg, program } from "./overlay.program";
import { documentInspection } from "../shared/agent-document";
import { inspectable } from "../shared/tea/inspect";

const client = receivePort(() => window.kvist.connect()).then((port) =>
  openClient(OverlayRpcs, port),
);

const interpret: Interpret<Msg, Cmd, never, never> = (cmd) =>
  Cmd.match(cmd, {
    InjectCss: ({ css }) => Effect.sync(() => injectUserCss(css)),
    SendToMain: ({ intent }) =>
      Effect.promise(() => client).pipe(
        Effect.flatMap((rpc) => rpc.Dispatch(intent)),
        Effect.ignore,
      ),
  });

// Raw: the list is replaced wholesale on every push and never mutated.
let model = $state.raw<Model>(program.init.model);

const store = Effect.runSync(
  inspectable("overlay", Msg, documentInspection(), program, interpret).pipe(
    Scope.provide(Effect.runSync(Scope.make())),
  ),
);

Effect.runFork(
  Stream.runForEach(store.changes, (next) =>
    Effect.sync(() => {
      model = next;
    }),
  ),
);

void client.then((rpc) =>
  Effect.runFork(
    Stream.runForEach(rpc.Subscribe(), (event) => Effect.sync(() => store.dispatch(event))),
  ),
);

/** The overlay's loop, as its one component sees it. */
export const overlay = {
  get model(): Model {
    return model;
  },
  dispatch: store.dispatch,
};
