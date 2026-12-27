import { describe, expect, it } from "@effect/vitest";
import { Effect, Exit, Schema, Scope } from "effect";
import {
  changedPaths,
  inspectable,
  inspector,
  loopNamed,
  PAYLOAD_LIMIT,
  pick,
  registerLoop,
  sliceLoop,
  toJson,
} from "./inspect";
import { next } from "./program";
import * as Store from "./store";

describe("changedPaths", () => {
  it("is empty when nothing changed", () => {
    const model = { a: { b: 1 } };

    expect(changedPaths(model, model)).toEqual([]);
  });

  it("names changed slices two levels deep", () => {
    const tabs = { activeId: 1, list: [] };
    const before = { tabs, vim: { mode: "normal", count: 0 } };
    const after = { tabs, vim: { mode: "insert", count: 0 } };

    expect(changedPaths(before, after)).toEqual(["vim.mode"]);
  });

  it("stops at the depth limit and at non-plain values", () => {
    const before = { a: { b: { c: 1 } }, m: new Map() };
    const after = { a: { b: { c: 2 } }, m: new Map() };

    expect(changedPaths(before, after)).toEqual(["a.b", "m"]);
  });
});

describe("toJson", () => {
  it("writes a Map as entries and a Set as values", () => {
    expect(toJson({ m: new Map([[1, "a"]]), s: new Set(["x"]) })).toBe('{"m":[[1,"a"]],"s":["x"]}');
  });

  it("survives a cycle", () => {
    const cyclic: { self?: unknown } = {};

    cyclic.self = cyclic;
    expect(toJson(cyclic)).toContain("unencodable");
  });
});

describe("pick", () => {
  it("follows a dot path through objects and Maps", () => {
    const model = { tabs: { snapshots: new Map([[3, { url: "x" }]]) } };

    expect(pick(model, "tabs.snapshots.3.url")).toBe("x");
    expect(pick(model, undefined)).toBe(model);
    expect(pick(model, "tabs.missing.deeper")).toBeUndefined();
  });
});

const Msg = Schema.TaggedUnion({
  Set: { value: Schema.Number },
  Said: { text: Schema.String },
  Opened: {
    url: Schema.UndefinedOr(Schema.String),
    at: Schema.Struct({ after: Schema.UndefinedOr(Schema.Number) }),
  },
});

type Msg = typeof Msg.Type;

describe("inspector", () => {
  it("keeps only the last entries", () => {
    const watch = inspector<number, Msg, never>({ limit: 2 });

    for (let i = 0; i < 5; i++) watch.handled(Msg.cases.Set.make({ value: i }), i, i + 1, [], 0);

    expect(watch.log().map((entry) => entry.seq)).toEqual([4, 5]);
    expect(watch.log(4).length).toBe(1);
  });

  it("attributes a command completion even after its originating message is evicted", () => {
    const Cmd = Schema.TaggedUnion({ Go: {} });
    const watch = inspector<number, Msg, typeof Cmd.Type>({ limit: 1 });

    const slice = sliceLoop(
      {
        log: watch.log,
        busy: watch.busy,
        timings: watch.timings,
        state: () => null,
        dispatch: () => ({ ok: true }),
      },
      "test",
      new Set(["Set"]),
    );

    const [cmd] = watch.handled(Msg.cases.Set.make({ value: 1 }), 0, 1, [Cmd.cases.Go.make({})], 0);
    watch.handled(Msg.cases.Said.make({ text: "unrelated" }), 1, 1, [], 0);
    expect(slice.log()).toEqual([]);

    cmd!.ended(Exit.void);

    expect(slice.log(2)).toEqual([expect.objectContaining({ kind: "cmd-end", tag: "Go", seq: 3 })]);
    expect(slice.log()).toEqual(slice.log(2));
  });

  it("cuts a long payload", () => {
    const watch = inspector<number, Msg, never>();

    watch.handled(Msg.cases.Said.make({ text: "x".repeat(PAYLOAD_LIMIT * 2) }), 0, 0, [], 0);

    const [entry] = watch.log();
    const cut = entry?.kind === "msg" ? entry.msg : null;

    expect(cut).toEqual({
      truncated: toJson(Msg.cases.Said.make({ text: "x".repeat(PAYLOAD_LIMIT * 2) })).slice(
        0,
        PAYLOAD_LIMIT,
      ),
    });
  });
});

describe("inspector timings", () => {
  it("summarizes each update by its Msg tag", () => {
    const watch = inspector<number, Msg, never>();

    watch.handled(Msg.cases.Set.make({ value: 1 }), 0, 1, [], 2);
    watch.handled(Msg.cases.Set.make({ value: 2 }), 1, 2, [], 4);
    watch.handled(null, 0, 0, [], 9);

    expect(watch.timings()).toEqual({
      "update:Set": expect.objectContaining({ count: 2, total: 6, max: 4 }),
    });
  });

  it("times a Cmd from start to end, and starts over on reset", () => {
    let clock = 10;
    const Cmd = Schema.TaggedUnion({ Go: {} });
    const watch = inspector<number, Msg, typeof Cmd.Type>({ clock: () => clock });
    const go = [Cmd.cases.Go.make({})];
    const [cmd] = watch.handled(Msg.cases.Set.make({ value: 1 }), 0, 1, go, 0);

    clock = 35;
    cmd!.ended(Exit.void);

    expect(watch.timings(true)["cmd:Go"]).toMatchObject({ count: 1, total: 25 });
    expect(watch.timings()).toEqual({});
  });

  it("leaves out payloads and changed paths when lean", () => {
    const watch = inspector<{ a: number }, Msg, never>({ lean: true });

    watch.handled(Msg.cases.Set.make({ value: 1 }), { a: 0 }, { a: 1 }, [], 0);

    expect(watch.log()[0]).toMatchObject({ tag: "Set", msg: null, changed: [] });
  });
});

describe("registerLoop", () => {
  it.effect("reads state, and decodes what it dispatches", () =>
    Effect.gen(function* () {
      const watch = inspector<{ value: number }, Msg, never>();

      const store = yield* Store.make(
        {
          init: next({ value: 0 }),
          update: (msg: Msg, model: { value: number }) =>
            Msg.match(msg, {
              Set: ({ value }) => next({ value }),
              Said: () => next(model),
              Opened: () => next({ value: -1 }),
            }),
        },
        () => Effect.void,
        watch,
      );

      registerLoop("test", store, Msg, watch);

      const loop = loopNamed("test")!;

      expect(loop.dispatch(Msg.cases.Set.make({ value: 4 }))).toEqual({ ok: true });
      expect(loop.state()).toEqual({ value: 4 });
      expect(loop.state("value")).toBe(4);
      expect(loop.dispatch(JSON.parse('{"_tag":"Set","value":"four"}'))).toHaveProperty("error");
      expect(loop.dispatch(JSON.parse('{"_tag":"Nope"}'))).toHaveProperty("error");
      expect(store.get().value).toBe(4);
      expect(loop.dispatch(JSON.parse('{"_tag":"Opened","at":{}}'))).toEqual({ ok: true });
      expect(store.get().value).toBe(-1);
      expect(loop.dispatch(JSON.parse('{"_tag":"Set"}'))).toEqual({
        error: 'Missing key\n  at ["value"]',
      });
      expect(Object.getOwnPropertyDescriptor(globalThis, "__kvist")?.value.loops).toHaveProperty(
        "test",
      );
    }),
  );
});

describe("inspectable", () => {
  it.effect("forgets the loop when the store's scope closes", () =>
    Effect.gen(function* () {
      const scope = yield* Scope.make();

      yield* inspectable(
        "scoped",
        Msg,
        "full",
        { init: next(0), update: (_msg: Msg, model: number) => next(model) },
        () => Effect.void,
      ).pipe(Scope.provide(scope));

      expect(loopNamed("scoped")).toBeDefined();
      yield* Scope.close(scope, Exit.void);
      expect(loopNamed("scoped")).toBeUndefined();
    }),
  );
});
