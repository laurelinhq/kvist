import { describe, expect, it, test } from "vite-plus/test";
import { Result } from "effect";
import { parseRequest, Request, replyLine, runnerOnly } from "./protocol";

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

  it("reads the perf requests", () => {
    const perf = parseRequest('{"_tag":"Perf","reset":true}');
    const trace = parseRequest('{"_tag":"Trace","action":"stop","path":"/tmp/t.json"}');

    expect(Result.isSuccess(perf) && perf.success).toEqual(
      Request.cases.Perf.make({ reset: true }),
    );
    expect(Result.isSuccess(trace) && trace.success).toEqual(
      Request.cases.Trace.make({ action: "stop" }),
    );
    expect(Result.isSuccess(parseRequest('{"_tag":"Processes"}'))).toBe(true);
    expect(Result.isFailure(parseRequest('{"_tag":"Trace","action":"pause"}'))).toBe(true);
  });

  it("reads a runner request without changing the wrapped command", () => {
    const parsed = parseRequest('{"request":{"_tag":"Perf","reset":true},"perfToken":"token"}');

    expect(Result.isSuccess(parsed) && parsed.success).toEqual({
      request: Request.cases.Perf.make({ reset: true }),
      perfToken: "token",
    });
  });

  it("rejects a line that is not JSON, or not a request", () => {
    expect(Result.isFailure(parseRequest("state main"))).toBe(true);
    expect(Result.isFailure(parseRequest('{"_tag":"Nope"}'))).toBe(true);
    expect(Result.isFailure(parseRequest('{"_tag":"Keys"}'))).toBe(true);
  });
});

test("runner reservations block input and probe changes but allow inspection and recovery", () => {
  expect(runnerOnly(Request.cases.Keys.make({ keys: "i" }))).toBe(true);
  expect(runnerOnly(Request.cases.Perf.make({ reset: true }))).toBe(true);
  expect(runnerOnly(Request.cases.State.make({ loop: "main" }))).toBe(false);
  expect(runnerOnly(Request.cases.Quit.make({}))).toBe(false);
});

describe("replyLine", () => {
  it("is one line of JSON", () => {
    expect(replyLine({ ok: false, error: "a\nb" })).toBe('{"ok":false,"error":"a\\nb"}\n');
  });
});

describe("replyLine with values JSON cannot hold", () => {
  it("writes a BigInt as text", () => {
    expect(replyLine({ ok: true, value: 10n })).toBe('{"ok":true,"value":"10"}\n');
  });

  it("turns a cycle into an error reply", () => {
    const cyclic: { self?: unknown } = {};

    cyclic.self = cyclic;
    expect(JSON.parse(replyLine({ ok: true, value: cyclic }))).toMatchObject({ ok: false });
  });
});
