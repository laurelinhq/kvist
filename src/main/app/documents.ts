import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { WebContents } from "electron";
import { agentDocumentQuery, emulatePerfDocumentFocus, perfMode } from "../agent/mode";

/** The chrome-side documents Vite builds, by their HTML file's name. */
export type DocumentName = "index" | "overlay" | "palette" | "setup";

/** Where a chrome-side document is served from, without the query. */
function documentBase(name: DocumentName): URL {
  const devServer = process.env.VITE_DEV_SERVER_URL;

  return devServer === undefined || devServer === ""
    ? pathToFileURL(join(import.meta.dirname, `../renderer/${name}.html`))
    : new URL(`${name}.html`, devServer);
}

/** Whether `url` is the app's own copy of a document, not a page that happens to share its name. */
export function isDocumentUrl(url: string, name: DocumentName): boolean {
  if (!URL.canParse(url)) return false;
  const base = documentBase(name);
  const actual = new URL(url);

  return actual.origin === base.origin && actual.pathname === base.pathname;
}

/**
 * Loads one of the chrome-side documents: from the Vite dev server in
 * development, from the build otherwise.
 */
export function loadDocument(contents: WebContents, name: DocumentName): Promise<void> {
  const loaded = load(contents, name);

  return perfMode ? loaded.then(() => emulatePerfDocumentFocus(contents)) : loaded;
}

function load(contents: WebContents, name: DocumentName): Promise<void> {
  const devServer = process.env.VITE_DEV_SERVER_URL;

  if (devServer === undefined || devServer === "") {
    return contents.loadFile(join(import.meta.dirname, `../renderer/${name}.html`), {
      query: { ...agentDocumentQuery },
    });
  }

  const url = new URL(`${name}.html`, devServer);

  for (const [key, value] of Object.entries(agentDocumentQuery)) url.searchParams.set(key, value);

  return contents.loadURL(url.href);
}
