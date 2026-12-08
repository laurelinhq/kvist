import { join } from "node:path";
import type { WebContents } from "electron";
import { agentDocumentQuery } from "../agent/mode";

/** The chrome-side documents Vite builds, by their HTML file's name. */
export type DocumentName = "index" | "overlay" | "palette" | "setup";

/**
 * Loads one of the chrome-side documents: from the Vite dev server in
 * development, from the build otherwise.
 */
export function loadDocument(contents: WebContents, name: DocumentName): Promise<void> {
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
