import { Schema } from "effect";
import { ChromeIntent } from "../shared/rpc/chrome";
import { type Cmd, send } from "../renderer/features/link/link.program";
import { Appearance, InputMode } from "../shared/schema/config";
import { Region } from "../shared/schema/layout";
import { Density, type RecipeField, SetupDraft, SetupOptions } from "../shared/schema/setup";
import { choicesFor, initialChoices, SEARCH_ENGINES, type SetupChoices } from "../shared/setup";
import { next, type Next } from "../shared/tea/program";

export const STEPS = ["recipe", "colors", "input", "urlbar", "tabs", "search", "done"] as const;

export type Step = (typeof STEPS)[number];

export interface Model {
  /** The opening this document is showing; a new one starts over. */
  readonly seq: number | null;
  readonly options: SetupOptions | null;
  readonly step: number;
  readonly choices: SetupChoices | null;
  readonly touched: ReadonlyArray<RecipeField>;
  /** The custom search field is showing, rather than a listed engine. */
  readonly customSearch: boolean;
  readonly saving: boolean;
  readonly error: string | undefined;
}

export const init: Model = {
  seq: null,
  options: null,
  step: 0,
  choices: null,
  touched: [],
  customSearch: false,
  saving: false,
  error: undefined,
};

export const Msg = Schema.TaggedUnion({
  SetupOpened: { seq: Schema.Int, options: SetupOptions, draft: Schema.NullOr(SetupDraft) },
  SetupStatus: { saving: Schema.Boolean, error: Schema.UndefinedOr(Schema.String) },
  SetupClosed: {},
  RecipePicked: { id: Schema.String },
  ColorschemePicked: { id: Schema.String },
  AppearancePicked: { appearance: Appearance },
  InputModePicked: { mode: InputMode },
  OmniboxPicked: { region: Region },
  TabsPicked: { region: Region },
  DensityPicked: { density: Density },
  EnginePicked: { url: Schema.String },
  CustomSearchChosen: {},
  SearchTyped: { url: Schema.String },
  /** Enter, or the Next button. On the last step it finishes. */
  NextRequested: {},
  /** Escape, or the Back button. */
  BackRequested: {},
  SkipRequested: {},
  CancelRequested: {},
});

export type Msg = typeof Msg.Type;

type Result = Next<Model, never, Cmd>;

const I = ChromeIntent.cases;

export const stepOf = (model: Model): Step => STEPS[model.step] ?? "recipe";

/** Kept in step with main's own check, so Next can say why before main has to. */
export const hasQuery = (url: string): boolean => url.includes("{q}");

const isEngine = (url: string): boolean => SEARCH_ENGINES.some((engine) => engine.url === url);

function change(model: Model, choices: SetupChoices, touched = model.touched): Result {
  return next({ ...model, choices, touched, error: undefined }, [
    send(I.SetupChoicesChanged.make({ choices, touched })),
  ]);
}

/** Sets a recipe field by hand. It stays put when the recipe changes later. */
function pick<K extends RecipeField>(model: Model, field: K, value: SetupChoices[K]): Result {
  if (model.choices === null) return next(model);
  const touched = model.touched.includes(field) ? model.touched : [...model.touched, field];

  return change(model, { ...model.choices, [field]: value }, touched);
}

/** A new recipe brings its own settings, except the ones picked by hand. */
function pickRecipe(model: Model, id: string): Result {
  const recipe = model.options?.recipes.find((option) => option.id === id);

  if (recipe === undefined || model.choices === null) return next(model);
  const fresh = choicesFor(recipe, model.choices);
  const kept = Object.fromEntries(model.touched.map((field) => [field, model.choices![field]]));

  return change(model, { ...fresh, ...kept });
}

function forward(model: Model): Result {
  if (model.choices === null || model.saving) return next(model);

  if (stepOf(model) === "search" && !hasQuery(model.choices.searchUrl))
    return next({ ...model, error: 'The search URL needs a "{q}" where the query goes.' });

  if (model.step < STEPS.length - 1)
    return next({ ...model, step: model.step + 1, error: undefined });

  return next({ ...model, error: undefined }, [
    send(I.SetupFinished.make({ choices: model.choices, touched: model.touched })),
  ]);
}

function opened(
  model: Model,
  seq: number,
  options: SetupOptions,
  draft: SetupDraft | null,
): Result {
  if (seq === model.seq) return next({ ...model, options });
  const choices = draft?.choices ?? initialChoices(options) ?? null;

  return next({
    ...init,
    seq,
    options,
    choices,
    touched: draft?.touched ?? init.touched,
    customSearch: choices !== null && !isEngine(choices.searchUrl),
  });
}

/** What a save in flight would not see. The choices stay as they were sent. */
const isEdit = Schema.is(
  Schema.Union([
    Msg.cases.RecipePicked,
    Msg.cases.ColorschemePicked,
    Msg.cases.AppearancePicked,
    Msg.cases.InputModePicked,
    Msg.cases.OmniboxPicked,
    Msg.cases.TabsPicked,
    Msg.cases.DensityPicked,
    Msg.cases.EnginePicked,
    Msg.cases.CustomSearchChosen,
    Msg.cases.SearchTyped,
    Msg.cases.BackRequested,
    Msg.cases.CancelRequested,
  ]),
);

export function update(msg: Msg, model: Model): Result {
  if (model.saving && isEdit(msg)) return next(model);

  return Msg.match(msg, {
    SetupOpened: ({ seq, options, draft }) => opened(model, seq, options, draft),
    SetupStatus: ({ saving, error }) =>
      next({ ...model, saving, error: error ?? (saving ? undefined : model.error) }),
    SetupClosed: () => next(init),
    RecipePicked: ({ id }) => pickRecipe(model, id),
    ColorschemePicked: ({ id }) => pick(model, "colorscheme", id),
    AppearancePicked: ({ appearance }) => pick(model, "appearance", appearance),
    InputModePicked: ({ mode }) => pick(model, "inputMode", mode),
    OmniboxPicked: ({ region }) => pick(model, "omnibox", region),
    TabsPicked: ({ region }) => pick(model, "tabs", region),
    DensityPicked: ({ density }) =>
      model.choices === null ? next(model) : change(model, { ...model.choices, density }),
    EnginePicked: ({ url }) =>
      model.choices === null
        ? next(model)
        : change({ ...model, customSearch: false }, { ...model.choices, searchUrl: url }),
    CustomSearchChosen: () => next({ ...model, customSearch: true }),
    SearchTyped: ({ url }) =>
      model.choices === null ? next(model) : change(model, { ...model.choices, searchUrl: url }),
    NextRequested: () => forward(model),
    BackRequested: () => {
      if (model.step > 0) return next({ ...model, step: model.step - 1, error: undefined });

      return model.options?.mode === "reopen"
        ? next(model, [send(I.SetupCancelled.make({}))])
        : next(model);
    },
    SkipRequested: () =>
      model.saving ? next(model) : next(model, [send(I.SetupSkipped.make({}))]),
    CancelRequested: () =>
      model.saving ? next(model) : next(model, [send(I.SetupCancelled.make({}))]),
  });
}
