import { expect, test } from "vite-plus/test";
import { Msg as MessagesMsg } from "../messages/messages.program";
import { Cmd, init, Msg, update } from "./library.program";

const M = Msg.cases;
const C = Cmd.cases;

const loaded = update(
  M.LibraryLoaded.make({ bookmarked: ["https://saved/"], zoom: [["https://a", 1]] }),
  init,
).model;

test("toggling an unsaved page adds it under its title, or its URL when it has none", () => {
  expect(
    update(M.BookmarkToggled.make({ url: "https://new/", title: "New" }), loaded).cmds,
  ).toEqual([C.AddBookmark.make({ url: "https://new/", title: "New" })]);
  expect(update(M.BookmarkToggled.make({ url: "https://new/", title: "  " }), loaded).cmds).toEqual(
    [C.AddBookmark.make({ url: "https://new/", title: "https://new/" })],
  );
});

test("toggling a saved page removes every bookmark for it, and says so", () => {
  const result = update(M.BookmarkToggled.make({ url: "https://saved/", title: "Saved" }), loaded);

  expect(result.cmds).toEqual([C.RemoveBookmarks.make({ url: "https://saved/" })]);
  expect(result.msgs).toEqual([
    MessagesMsg.cases.MessageShown.make({
      message: { text: "removed bookmark https://saved/", level: "info" },
    }),
  ]);
});

test("removing one row from the panel deletes that row only", () => {
  const result = update(M.BookmarkRemoveRequested.make({ id: 7 }), loaded);

  expect(result.model).toBe(loaded);
  expect(result.cmds).toEqual([C.RemoveBookmark.make({ id: 7 })]);
});

test("a zoom change is clamped, kept for the next navigation, and saved", () => {
  const result = update(M.ZoomChanged.make({ origin: "https://a", level: 99 }), loaded);

  expect(result.model.zoom.get("https://a")).toBe(5.7);
  expect(result.cmds).toEqual([C.SaveZoom.make({ origin: "https://a", level: 5.7 })]);
});

const URL = "https://a/";

const commit = (model: typeof loaded, tab: number, load: number) =>
  update(M.VisitCommitted.make({ tab, load, url: URL, at: load }), model);

const committed = commit(loaded, 1, 1);
const recorded = update(M.VisitRecorded.make({ tab: 1, load: 1, id: 9 }), committed.model);

const title = (model: typeof loaded, tab: number, load: number, text = "A") =>
  update(M.TitleChanged.make({ tab, load, title: text }), model);

test("a committed visit is recorded", () => {
  expect(committed.cmds).toEqual([C.RecordVisit.make({ tab: 1, load: 1, url: URL, at: 1 })]);
});

test("a page title renames the visit its load recorded", () => {
  expect(recorded.cmds).toEqual([]);
  expect(title(recorded.model, 1, 1).cmds).toEqual([C.RetitleVisit.make({ id: 9, title: "A" })]);
});

test("a title that lands before its row waits for it", () => {
  const titled = title(committed.model, 1, 1);

  expect(titled.cmds).toEqual([]);
  expect(update(M.VisitRecorded.make({ tab: 1, load: 1, id: 9 }), titled.model).cmds).toEqual([
    C.RetitleVisit.make({ id: 9, title: "A" }),
  ]);
});

test("a blank title, an unrecorded load, or an unknown tab renames nothing", () => {
  const failed = update(M.VisitNotRecorded.make({ tab: 1, load: 1 }), committed.model);

  expect(title(recorded.model, 1, 1, " ")).toEqual({ model: recorded.model, cmds: [], msgs: [] });
  expect(title(failed.model, 1, 1).cmds).toEqual([]);
  expect(title(recorded.model, 2, 1).cmds).toEqual([]);
});

test("another tab on the same URL keeps its own visit", () => {
  const second = update(
    M.VisitRecorded.make({ tab: 2, load: 1, id: 10 }),
    commit(recorded.model, 2, 1).model,
  );

  expect(title(second.model, 1, 1, "One").cmds).toEqual([
    C.RetitleVisit.make({ id: 9, title: "One" }),
  ]);
  expect(title(second.model, 2, 1, "Two").cmds).toEqual([
    C.RetitleVisit.make({ id: 10, title: "Two" }),
  ]);
});

test("replies and titles from an older load of the tab rename nothing", () => {
  const again = commit(recorded.model, 1, 2);
  const stale = update(M.VisitRecorded.make({ tab: 1, load: 1, id: 9 }), again.model);

  expect(title(again.model, 1, 1).cmds).toEqual([]);
  expect(stale).toEqual({ model: again.model, cmds: [], msgs: [] });
  expect(update(M.VisitNotRecorded.make({ tab: 1, load: 1 }), again.model).model).toBe(again.model);
});

test("a closed tab forgets its visit", () => {
  const gone = update(M.TabGone.make({ tab: 1 }), recorded.model);

  expect(gone.model.visits.size).toBe(0);
  expect(title(gone.model, 1, 1).cmds).toEqual([]);
});

test("only the latest nonblank title waiting for a visit is saved", () => {
  const first = title(committed.model, 1, 1, "Loading");
  const latest = title(first.model, 1, 1, "Ready");
  const blank = title(latest.model, 1, 1, " \t");
  const result = update(M.VisitRecorded.make({ tab: 1, load: 1, id: 9 }), blank.model);

  expect(first.cmds).toEqual([]);
  expect(latest.cmds).toEqual([]);
  expect(blank.cmds).toEqual([]);
  expect(result.cmds).toEqual([C.RetitleVisit.make({ id: 9, title: "Ready" })]);
});

test("loading the library while a visit is pending preserves its title", () => {
  const pending = title(committed.model, 1, 1, "Page");
  const refreshed = update(M.LibraryLoaded.make({ bookmarked: [], zoom: [] }), pending.model);

  expect(update(M.VisitRecorded.make({ tab: 1, load: 1, id: 9 }), refreshed.model).cmds).toEqual([
    C.RetitleVisit.make({ id: 9, title: "Page" }),
  ]);
});

test("a record reply after a tab closes cannot revive its pending title", () => {
  const pending = title(committed.model, 1, 1);
  const gone = update(M.TabGone.make({ tab: 1 }), pending.model);
  const late = update(M.VisitRecorded.make({ tab: 1, load: 1, id: 9 }), gone.model);

  expect(late.cmds).toEqual([]);
  expect(title(late.model, 1, 1, "Late").cmds).toEqual([]);
});
