import { expect, test } from "vite-plus/test";
import { init, Msg, update } from "./completion.program";

const state = {
  anchor: { x: 0, y: 0, width: 100, height: 20 },
  grow: "down" as const,
};

test("the view follows the anchor, and null hides it", () => {
  const shown = update(Msg.cases.CompletionChanged.make({ state }), init).model;

  expect(shown.state).toEqual(state);
  expect(update(Msg.cases.CompletionChanged.make({ state: null }), shown).model.state).toBeNull();
});

const reach = { top: 0, right: 4, bottom: 4, left: 0 };

test("a measure keeps the height and the shadow's reach", () => {
  const measured = update(Msg.cases.CompletionMeasured.make({ height: 60, reach }), init).model;

  expect(measured.height).toBe(60);
  expect(measured.reach).toEqual(reach);
});

test("a new chrome document cannot inherit the last list or measurements", () => {
  const shown = update(Msg.cases.CompletionChanged.make({ state }), init).model;
  const measured = update(Msg.cases.CompletionMeasured.make({ height: 42, reach }), shown).model;

  expect(update(Msg.cases.CompletionReset.make({}), measured).model).toEqual(init);
});

test("a zero height keeps the last measure, shadow and all", () => {
  const measured = update(Msg.cases.CompletionMeasured.make({ height: 60, reach }), init).model;

  const hidden = update(
    Msg.cases.CompletionMeasured.make({ height: 0, reach: init.reach }),
    measured,
  ).model;

  expect(hidden.height).toBe(60);
  expect(hidden.reach).toEqual(reach);
});
