import { expect, test } from "vite-plus/test";
import { uiProcessCount } from "./overlays.ts";

test("all requested UI roles must resolve to one real PID", () => {
  const expected = ["chrome", "overlay", "setup", "palette"];
  const chrome = { pid: 1, roles: expected, kind: "chrome", type: "Tab" };
  const tab = { pid: 2, roles: ["tab:1"], kind: "tab", type: "Tab" };

  expect(uiProcessCount([chrome, tab], expected)).toBe(1);
  expect(() => uiProcessCount([{ ...chrome, pid: 0 }], expected)).toThrow("missing chrome");
  expect(() => uiProcessCount([{ ...chrome, roles: ["chrome"] }], expected)).toThrow(
    "missing overlay",
  );
  expect(() => uiProcessCount([chrome, { ...tab, roles: ["palette"] }], expected)).toThrow(
    "one UI process",
  );
});
