import { expect, test, vi } from "vite-plus/test";
import { ChromeEvent } from "../../shared/rpc/chrome";
import { type LogEntry, type Loop, sliceLoop } from "../../shared/tea/inspect";

test("Drive reads the named chrome slice, rejects unrelated messages and follows its commands", () => {
  const parent: Loop = {
    state: vi.fn((path) => path ?? null),
    dispatch: vi.fn(() => ({ ok: true as const })),
    log: (since = 0) =>
      (
        [
          {
            kind: "msg",
            seq: 1,
            at: 1,
            tag: "PaletteOpened",
            changed: [],
            msg: null,
            cmds: [{ id: 2, tag: "SendToMain" }],
          },
          { kind: "msg", seq: 2, at: 2, tag: "SetupOpened", changed: [], msg: null, cmds: [] },
          {
            kind: "cmd-end",
            seq: 3,
            at: 3,
            id: 2,
            tag: "SendToMain",
            origin: "PaletteOpened",
            outcome: "done",
            cause: undefined,
            msgs: [],
          },
          {
            kind: "cmd-end",
            seq: 4,
            at: 4,
            id: 1,
            tag: "SendToMain",
            origin: "SetupOpened",
            outcome: "done",
            cause: undefined,
            msgs: [],
          },
        ] satisfies LogEntry[]
      ).filter((entry) => entry.seq > since),
    timings: () => ({}),
    busy: () => [],
  };

  const slice = sliceLoop(parent, "palette", new Set(["PaletteOpened"]));
  expect(slice.state()).toBe("palette");
  expect(slice.state("opening.text")).toBe("palette.opening.text");
  expect(slice.dispatch(ChromeEvent.cases.SetupClosed.make({}))).toHaveProperty("error");
  expect(
    slice.dispatch(ChromeEvent.cases.PaletteOpened.make({ text: ":", seq: 1, size: undefined })),
  ).toEqual({ ok: true });
  expect(parent.dispatch).toHaveBeenCalledOnce();
  expect(slice.log().map((entry) => entry.seq)).toEqual([1, 3]);
  expect(slice.log(1).map((entry) => entry.seq)).toEqual([3]);
});
