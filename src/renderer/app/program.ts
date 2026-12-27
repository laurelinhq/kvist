import {
  combine,
  next,
  type Program,
  routesFor,
  tagsOf,
  taggedDecoder,
} from "../../shared/tea/program";
import * as Overlay from "../../overlay/overlay.program";
import * as Palette from "../../palette/palette.program";
import * as Setup from "../../setup/setup.program";
import * as Bookmarks from "../features/bookmarks/bookmarks.program";
import * as Downloads from "../features/downloads/downloads.program";
import * as Layout from "../features/layout/layout.program";
import * as Link from "../features/link/link.program";
import * as Main from "../features/main/main.program";
import * as Ui from "../features/ui/ui.program";

/**
 * The chrome's whole state. Every event main sends is itself a Msg here,
 * owned by the feature that renders it.
 */
export interface Model {
  readonly overlay: Overlay.Model;
  readonly palette: Palette.Model;
  readonly setup: Setup.Model;
  readonly bookmarks: Bookmarks.Model;
  readonly downloads: Downloads.Model;
  readonly layout: Layout.Model;
  readonly link: Link.Model;
  readonly main: Main.Model;
  readonly ui: Ui.Model;
}

/** Every Msg the chrome handles, for decoding one that arrives from outside. */
export const Msg = taggedDecoder([
  Overlay.Msg,
  Palette.Msg,
  Setup.Msg,
  Bookmarks.Msg,
  Downloads.Msg,
  Layout.Msg,
  Link.Msg,
  Main.Msg,
  Ui.Msg,
]);

export type Msg =
  | Overlay.Msg
  | Palette.Msg
  | Setup.Msg
  | Bookmarks.Msg
  | Downloads.Msg
  | Layout.Msg
  | Link.Msg
  | Main.Msg
  | Ui.Msg;

export type Cmd = Bookmarks.Cmd | Downloads.Cmd | Layout.Cmd | Link.Cmd;

export const surfaceTags = {
  overlay: tagsOf(Overlay.Msg),
  palette: tagsOf(Palette.Msg),
  setup: tagsOf(Setup.Msg),
};

const route = routesFor<Model, Msg, Cmd>();

export const program: Program<Model, Msg, Cmd> = {
  init: next({
    overlay: Overlay.init,
    palette: Palette.init,
    setup: Setup.init,
    bookmarks: Bookmarks.init,
    downloads: Downloads.init,
    layout: Layout.init,
    link: Link.init,
    main: Main.init,
    ui: Ui.init,
  }),
  update: combine<Model, Msg, Cmd>([
    route("overlay", Overlay.Msg, Overlay.update),
    route("palette", Palette.Msg, Palette.update),
    route("setup", Setup.Msg, Setup.update),
    route("bookmarks", Bookmarks.Msg, Bookmarks.update),
    route("downloads", Downloads.Msg, Downloads.update),
    route("layout", Layout.Msg, Layout.update),
    route("link", Link.Msg, Link.update),
    route("main", Main.Msg, Main.update),
    route("ui", Ui.Msg, Ui.update),
  ]),
  keyOf: (cmd) => {
    if (Downloads.Cmd.guards.LingerDownloads(cmd)) return "downloads-linger";

    if (Bookmarks.Cmd.guards.FetchBookmarks(cmd)) return "bookmarks-fetch";

    if (Layout.Cmd.guards.PeekTabStrip(cmd)) return "tabstrip-peek";

    return undefined;
  },
};
