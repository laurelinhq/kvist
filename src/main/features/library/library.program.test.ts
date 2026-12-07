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

const committed = update(M.VisitCommitted.make({ url: "https://a/", at: 5 }), loaded);
const recorded = update(M.VisitRecorded.make({ url: "https://a/", id: 9 }), committed.model);

test("a committed visit is recorded", () => {
  expect(committed.cmds).toEqual([C.RecordVisit.make({ url: "https://a/", at: 5 })]);
});

test("a page title renames the visit its load recorded", () => {
  expect(recorded.cmds).toEqual([]);
  expect(
    update(M.TitleChanged.make({ url: "https://a/", title: "A" }), recorded.model).cmds,
  ).toEqual([C.RetitleVisit.make({ id: 9, title: "A" })]);
});

test("a title that lands before its row waits for it", () => {
  const titled = update(M.TitleChanged.make({ url: "https://a/", title: "A" }), committed.model);

  expect(titled.cmds).toEqual([]);
  expect(update(M.VisitRecorded.make({ url: "https://a/", id: 9 }), titled.model).cmds).toEqual([
    C.RetitleVisit.make({ id: 9, title: "A" }),
  ]);
});

test("a blank title, an unrecorded load, or an unknown URL renames nothing", () => {
  const failed = update(M.VisitNotRecorded.make({ url: "https://a/" }), committed.model);

  expect(update(M.TitleChanged.make({ url: "https://a/", title: " " }), recorded.model)).toEqual({
    model: recorded.model,
    cmds: [],
    msgs: [],
  });
  expect(update(M.TitleChanged.make({ url: "https://a/", title: "A" }), failed.model).cmds).toEqual(
    [],
  );
  expect(
    update(M.TitleChanged.make({ url: "https://b/", title: "B" }), recorded.model).cmds,
  ).toEqual([]);
});

test("a later load of the same URL takes over its titles", () => {
  const again = update(M.VisitCommitted.make({ url: "https://a/", at: 6 }), recorded.model);
  const titled = update(M.TitleChanged.make({ url: "https://a/", title: "A" }), again.model);

  expect(titled.cmds).toEqual([]);
  expect(update(M.VisitRecorded.make({ url: "https://a/", id: 10 }), titled.model).cmds).toEqual([
    C.RetitleVisit.make({ id: 10, title: "A" }),
  ]);
});

test("only the last 200 loaded URLs keep their visit", () => {
  let model = recorded.model;

  for (let i = 0; i < 200; i++)
    model = update(M.VisitCommitted.make({ url: `https://n${i}/`, at: i }), model).model;

  expect(model.visits.size).toBe(200);
  expect(model.visits.has("https://a/")).toBe(false);
});
