import { describe, expect, it } from "vite-plus/test";
import { Result } from "effect";
import { parseRequest, Request, replyLine } from "./protocol";

describe("parseRequest", () => {
  it("reads a request line", () => {
    const parsed = parseRequest('{"_tag":"State","loop":"main","path":"vim.mode"}');

    expect(Result.isSuccess(parsed) && parsed.success).toEqual(
      Request.cases.State.make({ loop: "main", path: "vim.mode" }),
    );
  });

  it("keeps a Msg to dispatch as it came", () => {
    const parsed = parseRequest('{"_tag":"Dispatch","loop":"main","msg":{"_tag":"X","n":1}}');

    expect(Result.isSuccess(parsed) && parsed.success).toMatchObject({ msg: { n: 1 } });
  });

  it("rejects a line that is not JSON, or not a request", () => {
    expect(Result.isFailure(parseRequest("state main"))).toBe(true);
    expect(Result.isFailure(parseRequest('{"_tag":"Nope"}'))).toBe(true);
    expect(Result.isFailure(parseRequest('{"_tag":"Keys"}'))).toBe(true);
  });
});

describe("replyLine", () => {
  it("is one line of JSON", () => {
    expect(replyLine({ ok: false, error: "a\nb" })).toBe('{"ok":false,"error":"a\\nb"}\n');
  });
});
