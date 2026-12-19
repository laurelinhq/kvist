import { test } from "vite-plus/test";
import { init, type KeyInput, Msg, resolveKey, update } from "./vim.program";

const j: KeyInput = {
  key: "j",
  code: "KeyJ",
  control: false,
  alt: false,
  meta: false,
  shift: false,
};

test("the mode machine answers a key", async ({ bench }) => {
  await bench.compare(
    bench("resolveKey answers a bound key from the page", () => {
      resolveKey(init, j, "page");
    }),
    bench("update handles one KeyPressed", () => {
      update(Msg.cases.KeyPressed.make({ ...j, source: "page" }), init);
    }),
  );
});
