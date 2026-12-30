import { expect, it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { chromeEvent, chromeLink } from "../links";
import * as Tabs from "../features/tabs/tabs.program";

it.effect("each connection starts at the current strip, then gets only live changes", () =>
  Effect.gen(function* () {
    let model = Tabs.init;
    const link = chromeLink(() => Tabs.strip(model));

    const open = () => {
      const previous = model;
      model = Tabs.update(
        Tabs.Msg.cases.TabOpenRequested.make({
          url: "https://example.org",
          background: false,
          after: undefined,
          origin: null,
          opener: null,
        }),
        model,
      ).model;
      link.send.patches(Tabs.tabPatches(previous, model));
    };

    link.send.mode("insert");
    link.send.mode("normal");

    for (let connection = 0; connection < 2; connection++) {
      open();
      const start = model;

      const events = yield* link.events.stream.pipe(
        Stream.tap((event) =>
          Effect.sync(() => {
            if (chromeEvent.$is("StateChanged")(event)) open();
          }),
        ),
        Stream.take(3),
        Stream.runCollect,
      );

      expect(events).toEqual([
        chromeEvent.StateChanged({ state: Tabs.strip(start) }),
        chromeEvent.ModeChanged({ mode: "normal" }),
        chromeEvent.TabsPatched({ patches: Tabs.tabPatches(start, model) }),
      ]);
    }
  }),
);
