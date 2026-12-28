// Serves the generated pages on a free local port. Nothing reaches the network.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  AD_PATHS,
  adResource,
  heavyPage,
  heavyScript,
  heavyStyle,
  image,
  lightPage,
  longPage,
  type Resource,
} from "./sites.ts";

export interface Site {
  /** Like `http://127.0.0.1:53124`. */
  readonly origin: string;
  readonly close: () => Promise<void>;
}

/** The fixed pages, built once: generating the heavy page per request would time the server. */
function fixedRoutes(adOrigin: string): ReadonlyMap<string, Resource> {
  const routes = new Map<string, Resource>([
    ["/heavy", heavyPage(adOrigin)],
    ["/heavy.js", heavyScript()],
    ["/heavy.css", heavyStyle()],
    ["/long", longPage()],
    ["/blank", { type: "text/html", body: "<!doctype html><title>blank</title>" }],
    [
      "/preload-ready",
      {
        type: "text/html",
        body: `<!doctype html><title>readiness</title><script>
          addEventListener("DOMContentLoaded", () => requestAnimationFrame(at => { window.readyAt = at; }));
        </script>`,
      },
    ],
  ]);

  for (const path of AD_PATHS) routes.set(path, adResource(path));

  return routes;
}

/** The resource for `path`, or undefined for a 404. */
export function route(routes: ReadonlyMap<string, Resource>, path: string): Resource | undefined {
  const fixed = routes.get(path);

  if (fixed !== undefined) return fixed;
  const page = /^\/page\/(\d+)$/.exec(path);

  if (page !== null) return lightPage(Number(page[1]));
  const img = /^\/img\/(\d+)\.svg$/.exec(path);

  return img === null ? undefined : image(Number(img[1]));
}

export function serveSite(): Promise<Site> {
  let routes: ReadonlyMap<string, Resource> = new Map();

  const server = createServer((req, res) => {
    const url = URL.parse(req.url ?? "/", "http://localhost");

    if (url === null) {
      res.writeHead(400).end();

      return;
    }

    const resource = route(routes, url.pathname);

    if (resource === undefined) {
      res.writeHead(404).end();

      return;
    }

    // No caching, so a reload or a restored tab loads the same bytes again.
    res.writeHead(200, { "content-type": resource.type, "cache-control": "no-store" });
    res.end(resource.body);
  });

  return new Promise((done, failed) => {
    server.once("error", failed);
    server.listen(0, "127.0.0.1", () => {
      // SAFETY: a server listening on a TCP host and port reports an AddressInfo.
      const { port } = server.address() as AddressInfo;

      routes = fixedRoutes(`http://localhost:${port}`);
      done({
        origin: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((closed) => {
            server.closeAllConnections();
            server.close(() => closed());
          }),
      });
    });
  });
}
