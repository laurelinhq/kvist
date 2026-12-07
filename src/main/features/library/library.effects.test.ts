import { expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { testDatabase } from "../../db/database";
import { BookmarksRepo } from "../../services/bookmarks-repo";
import { HistoryRepo } from "../../services/history-repo";
import { SessionRepo } from "../../services/session-repo";
import { ZoomRepo } from "../../services/zoom-repo";
import type { Msg as MessagesMsg } from "../messages/messages.program";
import { interpret } from "./library.effects";
import { Cmd, Msg } from "./library.program";

const repos = Layer.mergeAll(
  HistoryRepo.layer,
  BookmarksRepo.layer,
  SessionRepo.layer,
  ZoomRepo.layer,
).pipe(Layer.provide(testDatabase));

it.effect("a recorded visit reports its tab, load, and persisted id before it is retitled", () =>
  Effect.gen(function* () {
    const history = yield* HistoryRepo;
    const replies: Array<Msg | MessagesMsg> = [];
    const dispatch = (message: Msg | MessagesMsg) => {
      replies.push(message);
    };
    const url = "https://example.com/guide";
    yield* interpret(Cmd.cases.RecordVisit.make({ tab: 4, load: 2, url, at: 120 }), dispatch);

    const [visit] = yield* history.recent();
    if (visit === undefined) throw new Error("Expected the visit to be recorded");
    expect(visit).toMatchObject({ url, title: url, visitedAt: 120 });
    expect(replies).toEqual([Msg.cases.VisitRecorded.make({ tab: 4, load: 2, id: visit.id })]);

    yield* interpret(Cmd.cases.RetitleVisit.make({ id: visit.id, title: "Guide" }), dispatch);
    expect(yield* history.recent()).toEqual([{ ...visit, title: "Guide" }]);
  }).pipe(Effect.provide(repos)),
);

it.effect("a skipped visit reports that its load was not recorded", () =>
  Effect.gen(function* () {
    const history = yield* HistoryRepo;
    const replies: Array<Msg | MessagesMsg> = [];
    yield* interpret(
      Cmd.cases.RecordVisit.make({ tab: 6, load: 3, url: "about:blank", at: 120 }),
      (message) => {
        replies.push(message);
      },
    );

    expect(replies).toEqual([Msg.cases.VisitNotRecorded.make({ tab: 6, load: 3 })]);
    expect(yield* history.recent()).toEqual([]);
  }).pipe(Effect.provide(repos)),
);
