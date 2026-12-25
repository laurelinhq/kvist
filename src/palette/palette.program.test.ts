import { expect, test } from "vite-plus/test";
import { ChromeIntent } from "../shared/rpc/chrome";
import { Cmd } from "../renderer/features/link/link.program";
import { init, commandOf, Msg, update } from "./palette.program";

const I = ChromeIntent.cases;
const sent = (msg: Msg) => update(msg, init).cmds;
const toMain = (intent: ChromeIntent) => [Cmd.cases.SendToMain.make({ intent })];

test("an opening replaces the last one", () => {
  const first = update(
    Msg.cases.PaletteOpened.make({ text: "https://a.test/", seq: 1, size: undefined }),
    init,
  ).model;

  const second = update(Msg.cases.PaletteOpened.make({ text: ":", seq: 2, size: "60ch" }), first);

  expect(second.model.opening).toEqual({ text: ":", seq: 2, size: "60ch" });
});

test("only a leading colon makes a command", () => {
  expect(commandOf(":tab.new x")).toBe("tab.new x");
  expect(commandOf(":")).toBe("");
  expect(commandOf("a:b")).toBeNull();
});

test("typed text goes to main to resolve, and a colon line runs as a command", () => {
  expect(sent(Msg.cases.DraftSubmitted.make({ draft: "kvist" }))).toEqual(
    toMain(I.PaletteSubmitted.make({ text: "kvist" })),
  );

  expect(sent(Msg.cases.DraftSubmitted.make({ draft: ":tab.new" }))).toEqual(
    toMain(I.PaletteCommand.make({ line: "tab.new" })),
  );
});

test("a picked row and a dismissal reach main; closing clears the draft", () => {
  const candidate = { label: "Docs", value: "7", kind: "tab" };

  expect(sent(Msg.cases.RowAccepted.make({ candidate }))).toEqual(
    toMain(I.PalettePicked.make({ candidate })),
  );

  expect(sent(Msg.cases.DismissRequested.make({}))).toEqual(toMain(I.PaletteDismissed.make({})));

  expect(update(Msg.cases.PaletteClosed.make({}), init).model.opening).toBeNull();
});
