import { Schema } from "effect";
import { TabId } from "../../../shared/schema/browser";
import { next, type Next } from "../../../shared/tea/program";
import { SessionState } from "../../session-state";
import { clamp } from "../../zoom";
import { type Msg as MessagesMsg, say } from "../messages/messages.program";

/**
 * What the user keeps between launches, as far as the loop needs to read
 * it on the spot: which URLs are bookmarked (for the strip's star) and each
 * origin's zoom (applied on every navigation). Writes leave as Cmds.
 */
export interface Model {
  readonly bookmarked: ReadonlySet<string>;
  readonly zoom: ReadonlyMap<string, number>;
  readonly visits: ReadonlyMap<TabId, Visit>;
  /** A replacement view starts counting loads at one again, but an earlier write may still finish. */
  readonly nextRequest: number;
  readonly pendingTitles: ReadonlyMap<number, string>;
}

interface Visit {
  readonly load: number;
  readonly request: number;
  readonly id: number | null;
}

export const init: Model = {
  bookmarked: new Set(),
  zoom: new Map(),
  visits: new Map(),
  nextRequest: 1,
  pendingTitles: new Map(),
};

export const Msg = Schema.TaggedUnion({
  LibraryLoaded: {
    bookmarked: Schema.Array(Schema.String),
    zoom: Schema.Array(Schema.Tuple([Schema.String, Schema.Finite])),
  },
  BookmarksChanged: { bookmarked: Schema.Array(Schema.String) },
  /** A committed main-frame load. The title at commit time is still the last page's. */
  VisitCommitted: { tab: TabId, load: Schema.Int, url: Schema.String, at: Schema.Finite },
  VisitRecorded: { tab: TabId, request: Schema.Int, id: Schema.Int },
  VisitNotRecorded: { tab: TabId, request: Schema.Int },
  /** The page's own title, which lands after its visit is committed. */
  TitleChanged: { tab: TabId, load: Schema.Int, title: Schema.String },
  TabGone: { tab: TabId },
  /** Bookmark the page, or remove every bookmark it already has. */
  BookmarkToggled: { url: Schema.String, title: Schema.String },
  /** One row deleted from the bookmarks panel; other rows for the same URL stay. */
  BookmarkRemoveRequested: { id: Schema.Int },
  ZoomChanged: { origin: Schema.String, level: Schema.Finite },
  /** The window closing with tabs open: the next launch restores them. */
  SessionClosed: { state: SessionState, at: Schema.Finite },
  /** Closing everything means the next launch looks like a first launch. */
  SessionEmptied: {},
});

export type Msg = typeof Msg.Type;

export const Cmd = Schema.TaggedUnion({
  RecordVisit: { tab: TabId, request: Schema.Int, url: Schema.String, at: Schema.Finite },
  RetitleVisit: { id: Schema.Int, title: Schema.String },
  AddBookmark: { url: Schema.String, title: Schema.String },
  RemoveBookmarks: { url: Schema.String },
  RemoveBookmark: { id: Schema.Int },
  SaveZoom: { origin: Schema.String, level: Schema.Finite },
  SaveSession: { state: SessionState, at: Schema.Finite },
  ClearSession: {},
});

export type Cmd = typeof Cmd.Type;

const withVisit = (model: Model, tab: TabId, visit: Visit): Model => ({
  ...model,
  visits: new Map(model.visits).set(tab, visit),
});

function withoutVisit(model: Model, tab: TabId): Model {
  const visits = new Map(model.visits);
  visits.delete(tab);

  return { ...model, visits };
}

function finishVisit(model: Model, tab: TabId, request: number, id: number | null) {
  const current = model.visits.get(tab);
  const title = model.pendingTitles.get(request);

  if (current?.request === request && current.id === null) {
    model = id === null ? withoutVisit(model, tab) : withVisit(model, tab, { ...current, id });
  }

  if (title === undefined) return next(model);
  const pendingTitles = new Map(model.pendingTitles);
  pendingTitles.delete(request);

  return next(
    { ...model, pendingTitles },
    id === null ? [] : [Cmd.cases.RetitleVisit.make({ id, title })],
  );
}

export function update(msg: Msg, model: Model): Next<Model, MessagesMsg, Cmd> {
  return Msg.match(msg, {
    LibraryLoaded: ({ bookmarked, zoom }) =>
      next({ ...model, bookmarked: new Set(bookmarked), zoom: new Map(zoom) }),
    BookmarksChanged: ({ bookmarked }) => next({ ...model, bookmarked: new Set(bookmarked) }),
    VisitCommitted: ({ tab, load, url, at }) => {
      const request = model.nextRequest;

      return next(
        withVisit({ ...model, nextRequest: request + 1 }, tab, { load, request, id: null }),
        [Cmd.cases.RecordVisit.make({ tab, request, url, at })],
      );
    },
    VisitRecorded: ({ tab, request, id }) => finishVisit(model, tab, request, id),
    VisitNotRecorded: ({ tab, request }) => finishVisit(model, tab, request, null),
    TitleChanged: ({ tab, load, title }) => {
      const visit = model.visits.get(tab);

      if (visit?.load !== load || title.trim() === "") return next(model);

      if (visit.id !== null)
        return next(model, [Cmd.cases.RetitleVisit.make({ id: visit.id, title })]);

      return next({
        ...model,
        pendingTitles: new Map(model.pendingTitles).set(visit.request, title),
      });
    },
    TabGone: ({ tab }) => next(withoutVisit(model, tab)),
    BookmarkToggled: ({ url, title }) =>
      model.bookmarked.has(url)
        ? next(model, [Cmd.cases.RemoveBookmarks.make({ url })], [say(`removed bookmark ${url}`)])
        : // A page that never set a title has nothing better than its URL.
          next(model, [Cmd.cases.AddBookmark.make({ url, title: title.trim() || url })]),
    BookmarkRemoveRequested: ({ id }) => next(model, [Cmd.cases.RemoveBookmark.make({ id })]),
    ZoomChanged: ({ origin, level }) => {
      const clamped = clamp(level);

      return next({ ...model, zoom: new Map(model.zoom).set(origin, clamped) }, [
        Cmd.cases.SaveZoom.make({ origin, level: clamped }),
      ]);
    },
    SessionClosed: ({ state, at }) => next(model, [Cmd.cases.SaveSession.make({ state, at })]),
    SessionEmptied: () => next(model, [Cmd.cases.ClearSession.make({})]),
  });
}
