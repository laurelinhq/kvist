import { Effect, Scope, Stream } from "effect";
import { injectUserCss } from "../shared/inject-css";
import { openClient, receivePort } from "../shared/rpc/client";
import { SetupRpcs } from "../shared/rpc/setup";
import type { Interpret } from "../shared/tea/store";
import { Cmd, type Model, Msg, program } from "./setup.program";
import { documentInspection } from "../shared/agent-document";
import { inspectable } from "../shared/tea/inspect";

const client = receivePort(() => window.kvist.connect()).then((port) =>
  openClient(SetupRpcs, port),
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

let model = $state.raw<Model>(program.init.model);

const store = Effect.runSync(
  inspectable("setup", Msg, documentInspection(), program, interpret).pipe(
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

/** The wizard's loop, as its components see it. */
export const setup = {
  get model(): Model {
    return model;
  },
  dispatch: store.dispatch,
};
