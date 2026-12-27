import { expect, test } from "vite-plus/test";
import { Cmd, send } from "../renderer/features/link/link.program";
import { ChromeIntent } from "../shared/rpc/chrome";
import { init, Msg, update } from "./overlay.program";

const anchor = { x: 1.25, y: 0, width: 100, height: 20 };
const candidate = { label: "a", value: "https://a/" };
const state = { candidates: [candidate], index: -1, anchor, grow: "down" as const };
const show = Msg.cases.CompletionStateChanged;
const I = ChromeIntent.cases;

test("only placement crosses the port; selection and rows stay local", () => {
  const first = update(show.make({ state }), init);
  expect(first.cmds).toEqual([
    send(I.CompletionOverlayChanged.make({ state: { anchor, grow: "down" } })),
  ]);
  const selected = update(show.make({ state: { ...state, index: 0 } }), first.model);
  expect(selected.cmds).toEqual([]);
  expect(selected.model.state?.index).toBe(0);
});

test("a click still carries the picked row after blur and a stale inset cannot reopen the menu", () => {
  const first = update(show.make({ state }), init);
  const closed = update(show.make({ state: null }), first.model);
  const inset = { left: 0.25, width: 100, edge: "top" as const, offset: 0 };
  const stale = update(Msg.cases.CompletionInsetChanged.make({ inset }), closed.model);
  expect(stale.model).toEqual(init);
  expect(update(Msg.cases.RowClicked.make({ candidate }), stale.model).cmds).toEqual([
    Cmd.cases.AcceptCompletion.make({ candidate }),
    send(I.ChromeFocusRequested.make({})),
  ]);
  expect(update(Msg.cases.MarginPressed.make({}), init).cmds).toEqual([
    send(I.ChromeFocusRequested.make({})),
  ]);
});

test("a measure keeps fractions and the shadow", () => {
  const measure = { height: 60.5, reach: { top: 1, right: 2, bottom: 3, left: 4 } };
  expect(update(Msg.cases.ListMeasured.make(measure), init).cmds).toEqual([
    send(I.CompletionMeasured.make(measure)),
  ]);
});
