import { type BrowserWindow, type Rectangle, type WebContents, WebContentsView } from "electron";

/** What the bridge needs from the running app, passed in so it imports no window glue. */
export interface Surfaces {
  readonly window: () => BrowserWindow | undefined;
  /** A tab's webContents: the active tab's when `id` is undefined. */
  readonly tab: (id?: number) => WebContents | undefined;
  readonly tabIds: () => ReadonlyArray<number>;
}

export type DocumentName = "chrome" | "overlay" | "palette" | "setup";

export const DOCUMENT_NAMES: ReadonlyArray<DocumentName> = [
  "chrome",
  "overlay",
  "palette",
  "setup",
];

const DOCUMENT_FILES: Readonly<Record<Exclude<DocumentName, "chrome">, string>> = {
  overlay: "/overlay.html",
  palette: "/palette.html",
  setup: "/setup.html",
};

/**
 * Where an evaluate runs. A `tab` runs in the page's own world, a `page` in
 * the tab preload's isolated world, where the page loop lives.
 */
export type Target =
  | { readonly kind: "document"; readonly name: DocumentName; readonly contents: WebContents }
  | {
      readonly kind: "tab" | "page";
      readonly id: number | undefined;
      readonly contents: WebContents;
    };

const isDocumentName = (name: string): name is DocumentName =>
  DOCUMENT_NAMES.some((known) => known === name);

const pathOf = (url: string): string => (URL.canParse(url) ? new URL(url).pathname : "");

/**
 * A chrome-side document's webContents, while it exists. Only the window's
 * own child views count, never a tab, so a page at `/overlay.html` is not
 * taken for the overlay.
 */
export function documentContents(surfaces: Surfaces, name: DocumentName): WebContents | undefined {
  const window = surfaces.window();

  if (window === undefined || window.isDestroyed()) return undefined;

  if (name === "chrome") return window.webContents;
  const file = DOCUMENT_FILES[name];
  const tabs = new Set(surfaces.tabIds().map((id) => surfaces.tab(id)));

  return childViews(window)
    .map((view) => view.contents)
    .find((contents) => !tabs.has(contents) && pathOf(contents.getURL()).endsWith(file));
}

/** Reads `chrome`, `overlay`, `palette`, `setup`, `tab`, `tab:<id>`, `page` or `page:<id>`. */
export function resolveTarget(surfaces: Surfaces, name: string): Target | string {
  if (isDocumentName(name)) {
    const contents = documentContents(surfaces, name);

    return contents === undefined ? `${name} is not open` : { kind: "document", name, contents };
  }

  const [, kind, id] = /^(tab|page)(?::(\d+))?$/.exec(name) ?? [];

  if (kind !== "tab" && kind !== "page") return `unknown target ${name}`;
  const tabId = id === undefined ? undefined : Number(id);
  const contents = surfaces.tab(tabId);

  if (contents === undefined || contents.isDestroyed()) return `no tab ${id ?? "is active"}`;

  return { kind, id: tabId, contents };
}

/** One child view of the window, in the order Electron composites them. */
export interface ViewInfo {
  readonly contents: WebContents;
  readonly bounds: Rectangle;
  readonly visible: boolean;
}

export function childViews(window: BrowserWindow): ReadonlyArray<ViewInfo> {
  return window.contentView.children.flatMap((view) =>
    view instanceof WebContentsView && !view.webContents.isDestroyed()
      ? [{ contents: view.webContents, bounds: view.getBounds(), visible: view.getVisible() }]
      : [],
  );
}

/** Every target `pnpm drive` can name right now. */
export function listTargets(surfaces: Surfaces) {
  const window = surfaces.window();
  const views = window === undefined ? [] : childViews(window);

  const visible = (contents: WebContents) =>
    views.find((view) => view.contents === contents)?.visible ?? false;

  const documents = DOCUMENT_NAMES.flatMap((name) => {
    const contents = documentContents(surfaces, name);

    if (contents === undefined) return [];

    return [
      {
        name,
        url: contents.getURL(),
        visible: name === "chrome" ? (window?.isVisible() ?? false) : visible(contents),
        loading: contents.isLoading(),
      },
    ];
  });

  const active = surfaces.tab();

  const tabs = surfaces.tabIds().flatMap((id) => {
    const contents = surfaces.tab(id);

    if (contents === undefined || contents.isDestroyed()) return [];

    return [
      {
        name: `tab:${id}`,
        url: contents.getURL(),
        visible: visible(contents),
        loading: contents.isLoading(),
        active: contents === active,
      },
    ];
  });

  return [...documents, ...tabs];
}
