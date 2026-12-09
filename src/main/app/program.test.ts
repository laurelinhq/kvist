import { describe, expect, it } from "vite-plus/test";
import { Result, Schema } from "effect";
import * as Tabs from "../features/tabs/tabs.program";
import * as Vim from "../features/vim/vim.program";
import { Msg } from "./program";

describe("Msg", () => {
  const decode = Schema.decodeUnknownResult(Msg);

  const message = (input: unknown) =>
    Result.match(decode(input), { onSuccess: () => "ok", onFailure: (e) => e.message });

  it("decodes each feature's Msgs", () => {
    expect(message(Tabs.Msg.cases.TabActivated.make({ id: 3 }))).toBe("ok");
    expect(message(Vim.Msg.cases.HintsEnded.make({}))).toBe("ok");
  });

  it("reports only the case a tag names", () => {
    expect(message(JSON.parse('{"_tag":"TabActivated"}'))).toBe('Missing key\n  at ["id"]');
  });

  it("rejects a tag no feature owns", () => {
    expect(message(JSON.parse('{"_tag":"Nope"}'))).not.toBe("ok");
  });
});
