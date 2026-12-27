import { Schema } from "effect";
import { NO_REACH } from "../../../shared/completion/shadow-reach";
import { CompletionGeometry, CompletionReach } from "../../../shared/schema/completion";
import { next, type Next } from "../../../shared/tea/program";

/** Only native placement crosses the port. Rows and selection stay in chrome. */
export interface Model {
  readonly state: CompletionGeometry | null;
  /** The rendered list's height, or null before the overlay has measured one. */
  readonly height: number | null;
  /** How far the list's shadow paints past it, so its view has room for it. */
  readonly reach: CompletionReach;
}

export const init: Model = { state: null, height: null, reach: NO_REACH };

export const Msg = Schema.TaggedUnion({
  CompletionReset: {},
  CompletionChanged: { state: Schema.NullOr(CompletionGeometry) },
  CompletionMeasured: { height: Schema.Finite, reach: CompletionReach },
});

export type Msg = typeof Msg.Type;

export function update(msg: Msg, model: Model): Next<Model, never, never> {
  return Msg.match(msg, {
    CompletionReset: () => next(init),
    CompletionChanged: ({ state }) => next({ ...model, state }),
    // A hidden list measures zero, and an absent one has no shadow. Keeping
    // the last real measure places a reopened list right before it measures again.
    CompletionMeasured: ({ height, reach }) =>
      next(height === 0 ? model : { ...model, height, reach }),
  });
}
