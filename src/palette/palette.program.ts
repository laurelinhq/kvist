import { Schema } from "effect";
import { ChromeIntent } from "../shared/rpc/chrome";
import { type Cmd, send } from "../renderer/features/link/link.program";
import { CompletionCandidate } from "../shared/schema/completion";
import { next, type Next } from "../shared/tea/program";

/** The latest opening main announced. The draft is the input's own, as in the omnibox. */
export interface Opening {
  readonly text: string;
  readonly seq: number;
  readonly size: string | undefined;
}

export interface Model {
  readonly opening: Opening | null;
}

export const Msg = Schema.TaggedUnion({
  PaletteOpened: {
    text: Schema.String,
    seq: Schema.Int,
    size: Schema.UndefinedOr(Schema.String),
  },
  PaletteClosed: {},
  /** Enter on what was typed, with nothing picked. */
  DraftSubmitted: { draft: Schema.String },
  RowAccepted: { candidate: CompletionCandidate },
  /** Escape, or a click beside the panel. */
  DismissRequested: {},
});

export type Msg = typeof Msg.Type;

const I = ChromeIntent.cases;

export const init: Model = { opening: null };

/** A leading colon turns the palette into the command line. */
export const commandOf = (draft: string): string | null =>
  draft.startsWith(":") ? draft.slice(1) : null;

function submit(draft: string): ChromeIntent {
  const line = commandOf(draft);

  return line === null ? I.PaletteSubmitted.make({ text: draft }) : I.PaletteCommand.make({ line });
}

export function update(msg: Msg, model: Model): Next<Model, never, Cmd> {
  return Msg.match(msg, {
    PaletteOpened: ({ text, seq, size }) =>
      model.opening?.seq === seq ? next(model) : next({ opening: { text, seq, size } }),
    PaletteClosed: () => next(init),
    DraftSubmitted: ({ draft }) => next(model, [send(submit(draft))]),
    RowAccepted: ({ candidate }) => next(model, [send(I.PalettePicked.make({ candidate }))]),
    DismissRequested: () => next(model, [send(I.PaletteDismissed.make({}))]),
  });
}
