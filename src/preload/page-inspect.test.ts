import { expect, test, vi } from "vite-plus/test";
import type { Loop } from "../shared/tea/inspect";
import { inspectPage } from "./page-inspect";

test("named logs filter by sequence and keep timestamps for merged logs", () => {
  vi.stubGlobal("__kvist", undefined);
  process.argv.push("--kvist-agent");

  try {
    const record = inspectPage(
      () => null,
      () => [],
    );

    record?.("FocusChanged", null, performance.now());
    record?.("EditsChanged", null, performance.now());

    // SAFETY: inspectPage installs the page observer when agent mode is on.
    const world = globalThis as typeof globalThis & {
      __kvist: { loops: { page: Pick<Loop, "log"> } };
    };

    const { log } = world.__kvist.loops.page;

    expect(log().map(({ seq }) => seq)).toEqual([1, 2]);
    expect(log(1)).toMatchObject([{ seq: 2, at: expect.any(Number) }]);
    expect(log(2)).toEqual([]);
  } finally {
    process.argv.pop();
    vi.unstubAllGlobals();
  }
});
