import { Schema } from "effect";
import { ChildRequest } from "../../../shared/schema/surface";
import { ChromeIntent } from "../../../shared/rpc/chrome";
import { CompletionCandidate } from "../../../shared/schema/completion";
import { next, type Next } from "../../../shared/tea/program";
import { Msg as LayoutMsg } from "../layout/layout.program";

/** The chrome's way out: to main, to the document, and to whichever input owns the overlay. */
export interface Model {
  readonly sent: number;
}

export const init: Model = { sent: 0 };

export const Msg = Schema.TaggedUnion({
  ChildRequested: { request: ChildRequest },
  ChildLoaded: { request: ChildRequest },
  ChildRetired: { request: ChildRequest },
  /** A button, a key or an input asked main for something. */
  IntentSent: { intent: ChromeIntent },
  /** Main asks the chrome to focus its own omnibox; main only moves window focus. */
  OmniboxFocusRequested: {},
});

export type Msg = typeof Msg.Type;

export const Cmd = Schema.TaggedUnion({
  OpenChild: { request: ChildRequest },
  MountChild: { request: ChildRequest },
  ForgetChild: { request: ChildRequest },
  SendToMain: { intent: ChromeIntent },
  InjectCss: { css: Schema.String },
  FocusElement: { name: Schema.String },
  AcceptCompletion: { candidate: CompletionCandidate },
});

export type Cmd = typeof Cmd.Type;

export const send = (intent: ChromeIntent): Cmd => Cmd.cases.SendToMain.make({ intent });

export function update(msg: Msg, model: Model): Next<Model, LayoutMsg, Cmd> {
  return Msg.match(msg, {
    ChildRequested: ({ request }) => next(model, [Cmd.cases.OpenChild.make({ request })]),
    ChildLoaded: ({ request }) => next(model, [Cmd.cases.MountChild.make({ request })]),
    ChildRetired: ({ request }) => next(model, [Cmd.cases.ForgetChild.make({ request })]),
    IntentSent: ({ intent }) => next({ sent: model.sent + 1 }, [send(intent)]),
    // Summoned too: a hidden omnibox has no input to focus until it renders.
    OmniboxFocusRequested: () =>
      next(
        model,
        [Cmd.cases.FocusElement.make({ name: "omnibox" })],
        [LayoutMsg.cases.OmniboxSummoned.make({})],
      ),
  });
}
