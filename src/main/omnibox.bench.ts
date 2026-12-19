import { Effect, Layer, ManagedRuntime } from "effect";
import { test } from "vite-plus/test";
import type { BrowserState } from "../shared/schema/browser";
import { testDatabase } from "./db/database";
import { omniboxSuggestions } from "./omnibox";
import { BookmarksRepo } from "./services/bookmarks-repo";
import { HistoryRepo } from "./services/history-repo";

const ROWS = 5_000;

const layer = Layer.mergeAll(HistoryRepo.layer, BookmarksRepo.layer).pipe(
  Layer.provideMerge(testDatabase),
);

const seed = Effect.gen(function* () {
  const history = yield* HistoryRepo;
  const bookmarks = yield* BookmarksRepo;

  for (let i = 0; i < ROWS; i++) {
    yield* history.record({
      url: `https://site-${i}.example/page`,
      title: `Page ${i} about things`,
      visitedAt: i + 1,
    });
  }

  for (let i = 0; i < 50; i++) {
    yield* bookmarks.add({
      url: `https://mark-${i}.example/`,
      title: `Mark ${i}`,
      createdAt: i + 1,
    });
  }
});

const browser: BrowserState = { tabs: [], activeId: null };

test(`the omnibox over ${ROWS} history rows`, async ({ bench }) => {
  const runtime = ManagedRuntime.make(layer);

  try {
    await runtime.runPromise(seed);
    await bench("omniboxSuggestions answers a query", async () => {
      await runtime.runPromise(omniboxSuggestions("things", browser));
    }).run();
  } finally {
    await runtime.dispose();
  }
});
