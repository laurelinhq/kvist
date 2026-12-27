import { Schema } from "effect";
import { Rect } from "../shared/schema/browser";
import {
  CompletionCandidate,
  CompletionInset,
  CompletionOverlayState,
  CompletionReach,
} from "../shared/schema/completion";
import { next, type Next } from "../shared/tea/program";
import { ChromeIntent } from "../shared/rpc/chrome";
import { Cmd, send } from "../renderer/features/link/link.program";

export interface Model {
  readonly state: CompletionOverlayState | null;
  readonly inset: CompletionInset | null;
}

export const init: Model = { state: null, inset: null };

export const Msg = Schema.TaggedUnion({
  CompletionStateChanged: { state: Schema.NullOr(CompletionOverlayState) },
  CompletionInsetChanged: { inset: Schema.NullOr(CompletionInset) },
  ListMeasured: { height: Schema.Finite, reach: CompletionReach },
  RowClicked: { candidate: CompletionCandidate },
  MarginPressed: {},
});

export type Msg = typeof Msg.Type;

const sameAnchor = Schema.toEquivalence(Rect);
const focus = send(ChromeIntent.cases.ChromeFocusRequested.make({}));

export function update(msg: Msg, model: Model): Next<Model, never, Cmd> {
  return Msg.match(msg, {
    CompletionStateChanged: ({ state }) => {
      if (!state && !model.state) return next(model);
      const geometry = state ? { anchor: state.anchor, grow: state.grow } : null;

      const changed =
        !model.state ||
        !state ||
        model.state.grow !== state.grow ||
        !sameAnchor(model.state.anchor, state.anchor);

      const cmds = changed
        ? [send(ChromeIntent.cases.CompletionOverlayChanged.make({ state: geometry }))]
        : [];

      return next({ state, inset: state ? model.inset : null }, cmds);
    },
    CompletionInsetChanged: ({ inset }) => next({ ...model, inset: model.state ? inset : null }),
    ListMeasured: ({ height, reach }) =>
      next(model, [send(ChromeIntent.cases.CompletionMeasured.make({ height, reach }))]),
    RowClicked: ({ candidate }) =>
      next(model, [Cmd.cases.AcceptCompletion.make({ candidate }), focus]),
    MarginPressed: () => next(model, [focus]),
  });
}
