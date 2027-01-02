import { Redacted, Schema } from "effect";
import { next, type Next } from "../../../shared/tea/program";
import { SessionState, WindowBounds } from "../../session-state";
import type { Model as ConfigModel } from "../config/config.program";
import { type Msg as MessagesMsg, warn } from "../messages/messages.program";
import { type Msg as PromptsMsg, Msg as PromptsMsgs } from "../prompts/prompts.program";
import {
  isHomepage,
  type Model as TabsModel,
  type Msg as TabsMsg,
  Msg as TabsMsgs,
  sessionTabs,
  untouchedHomepage,
} from "../tabs/tabs.program";

/** The one saved session: when it may be overwritten, and when to offer it back. */
export interface Model {
  /** While `asking`, the saved row is the only copy of a crashed session, so nothing writes to it. */
  readonly phase: "closed" | "asking" | "open";
  /** What the last run left, until it is restored. */
  readonly last: SessionState | null;
  /** Whether this run has replaced the saved row. */
  readonly wrote: boolean;
}

export const init: Model = { phase: "closed", last: null, wrote: false };

export const Msg = Schema.TaggedUnion({
  /** The chrome is up, and `saved` is what the last run left. */
  SessionOpened: { saved: Schema.NullOr(SessionState) },
  SessionRestoreAnswered: { allow: Schema.Boolean },
  SessionRestoreRequested: {},
  SessionSaveDue: { bounds: WindowBounds, at: Schema.Finite },
  /** The window is going. `state` has each page's history, which only a live view can give. */
  SessionWindowClosing: { state: SessionState, at: Schema.Finite },
});

export type Msg = typeof Msg.Type;

export const Cmd = Schema.TaggedUnion({
  SaveSession: { state: SessionState, at: Schema.Finite },
  MarkSessionClean: { bounds: Schema.NullOr(WindowBounds) },
});

export type Cmd = typeof Cmd.Type;

/** The slices a decision here reads. */
interface Root {
  readonly config: ConfigModel;
  readonly tabs: TabsModel;
}

type Result = Next<Model, Msg | TabsMsg | PromptsMsg | MessagesMsg, Cmd>;

const C = Cmd.cases;

/** Whether the session holds more than a homepage nobody used. */
function worthRestoring({ tabs: saved }: SessionState, tabs: TabsModel): boolean {
  const [only, ...others] = saved;

  if (only === undefined) return false;
  const visited = only.history === null ? 1 : Redacted.value(only.history).entries.length;

  return others.length > 0 || visited > 1 || !isHomepage(tabs, only.url);
}

/** Nothing opened in this run, so the row still describes the last one. */
const idle = (model: Model, tabs: TabsModel): boolean =>
  !model.wrote && (tabs.order.length === 0 || untouchedHomepage(tabs) !== null);

/** A refusal keeps `last`, so the command can still undo a mistaken key. */
const refuse = (model: Model): Result =>
  next({ ...model, phase: "open" }, [C.MarkSessionClean.make({ bounds: null })]);

function open(saved: SessionState | null, { tabs }: Root): Result {
  const last = saved !== null && worthRestoring(saved, tabs) ? saved : null;
  const asking = last !== null && !last.cleanExit;

  const homepage = TabsMsgs.cases.TabOpenRequested.make({
    url: undefined,
    after: undefined,
    background: false,
    origin: null,
    opener: null,
  });

  return next(
    { phase: asking ? "asking" : "open", last, wrote: false },
    [],
    asking
      ? [homepage, PromptsMsgs.cases.SessionRestoreAsked.make({ tabCount: last.tabs.length })]
      : [homepage],
  );
}

function restore(model: Model, { config, tabs }: Root): Result {
  if (model.last === null) return next(model, [], [warn("no session to restore")]);
  const replace = untouchedHomepage(tabs);

  return next(
    { ...model, phase: "open", last: null },
    [],
    [
      PromptsMsgs.cases.SessionRestoreAbandoned.make({}),
      TabsMsgs.cases.SessionTabsRestored.make({
        tabs: model.last.tabs,
        activeIndex: model.last.activeIndex,
        lazy: config.current?.settings.tabRestore !== "eager",
        ...(replace !== null && { replace }),
      }),
    ],
  );
}

function save(
  model: Model,
  msg: Extract<Msg, { _tag: "SessionSaveDue" }>,
  tabs: TabsModel,
): Result {
  if (model.phase !== "open" || idle(model, tabs)) return next(model);
  const state = { ...sessionTabs(tabs), ...msg.bounds, cleanExit: false };

  if (state.tabs.length === 0) return next(model);

  return next({ ...model, wrote: true }, [C.SaveSession.make({ state, at: msg.at })]);
}

function close(
  model: Model,
  { state, at }: Extract<Msg, { _tag: "SessionWindowClosing" }>,
  tabs: TabsModel,
): Result {
  const closed: Model = { ...model, phase: "closed" };

  // Closing the window is not an answer: the next launch asks again.
  if (model.phase === "asking")
    return next(closed, [], [PromptsMsgs.cases.SessionRestoreAbandoned.make({})]);

  if (model.phase === "closed") return next(model);

  if (!idle(model, tabs)) return next(closed, [C.SaveSession.make({ state, at })]);
  const { width, height, x, y } = state;

  return next(closed, [
    model.last === null
      ? C.SaveSession.make({ state: { ...state, tabs: [], activeIndex: 0 }, at })
      : C.MarkSessionClean.make({ bounds: { width, height, x, y } }),
  ]);
}

export function update(msg: Msg, model: Model, root: Root): Result {
  return Msg.match(msg, {
    SessionOpened: ({ saved }) => open(saved, root),
    SessionRestoreAnswered: ({ allow }) => {
      if (model.phase !== "asking") return next(model);

      return allow ? restore(model, root) : refuse(model);
    },
    SessionRestoreRequested: () => restore(model, root),
    SessionSaveDue: (due) => save(model, due, root.tabs),
    SessionWindowClosing: (closing) => close(model, closing, root.tabs),
  });
}
