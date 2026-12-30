import type { OnBeforeSendHeadersListenerDetails, WebFrameMain } from "electron";
import { Effect } from "effect";
import { runtime } from "./app/runtime";
import { HistoryRepo, type HistoryRow } from "./services/history-repo";

const NEWTAB_ORIGIN = "kvist://newtab";
const RECENT_HEADER = "x-kvist-newtab";
const stamp = crypto.randomUUID();

type Frame = Pick<WebFrameMain, "origin" | "url">;

interface RecentRequest extends Pick<
  OnBeforeSendHeadersListenerDetails,
  "requestHeaders" | "resourceType" | "initiatorOrigin"
> {
  readonly frame?: Frame | null;
}

function isNewtab(frame: Frame): boolean {
  try {
    const url = new URL(frame.url);

    return (
      frame.origin === NEWTAB_ORIGIN &&
      url.protocol === "kvist:" &&
      url.host === "newtab" &&
      (url.pathname === "/" || url.pathname === "" || url.pathname === "/index.html")
    );
  } catch {
    // Electron throws when the document disappears during a request.
    return false;
  }
}

export function stampNewtabFrame(details: RecentRequest, owner: Frame | undefined) {
  const headers = Object.fromEntries(
    Object.entries(details.requestHeaders).filter(([name]) => name.toLowerCase() !== RECENT_HEADER),
  );

  const { frame, resourceType, initiatorOrigin } = details;

  if (!frame || frame !== owner || resourceType !== "xhr" || !isNewtab(frame)) return headers;

  if (initiatorOrigin !== undefined && initiatorOrigin !== NEWTAB_ORIGIN) return headers;

  return { ...headers, [RECENT_HEADER]: stamp };
}

interface RecentPage {
  readonly title: string;
  readonly host: string;
  readonly url: string;
}

export function recentPages(
  visits: ReadonlyArray<Pick<HistoryRow, "title" | "url">>,
): RecentPage[] {
  const pages: RecentPage[] = [];

  for (const visit of visits) {
    const url = URL.parse(visit.url);

    if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) continue;

    if (url.username || url.password || pages.some((page) => page.url === url.href)) continue;

    pages.push({ title: visit.title, host: url.host, url: url.href });

    if (pages.length === 3) break;
  }

  return pages;
}

export async function handleRecentRequest(request: Request): Promise<Response> {
  const headers = { "cache-control": "no-store" };

  if (request.headers.get(RECENT_HEADER) !== stamp)
    return new Response(null, { status: 403, headers });

  if (request.method !== "GET") return new Response(null, { status: 405, headers });

  const visits = await runtime.runPromise(
    Effect.flatMap(Effect.service(HistoryRepo), (repo) => repo.recent(32)),
  );

  return Response.json(recentPages(visits), { headers });
}
