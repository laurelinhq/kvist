import { test } from "vite-plus/test";
import { init, type Model, Msg, strip, update } from "./tabs.program";

const M = Msg.cases;

const open = (url: string) =>
  M.TabOpenRequested.make({ url, after: undefined, background: true, origin: null, opener: null });

function fifty(): Model {
  let model = update(
    M.ContentRectMeasured.make({ rect: { x: 0, y: 40, width: 800, height: 560 }, radius: 11 }),
    init,
  ).model;

  for (let i = 0; i < 50; i++) model = update(open(`https://page-${i}.example/`), model).model;

  return model;
}

const model = fifty();

test("the tab collection with 50 tabs", async ({ bench }) => {
  await bench.compare(
    bench("update opens one more tab", () => {
      update(open("https://new.example/"), model);
    }),
    bench("update closes a tab in the middle", () => {
      update(M.TabCloseRequested.make({ id: 25 }), model);
    }),
    bench("strip builds the state the chrome receives", () => {
      strip(model);
    }),
  );
});
