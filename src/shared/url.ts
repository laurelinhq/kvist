const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const LOOKS_LIKE_HOST = /^[^\s/]+\.[^\s/]+/;

/**
 * The search template used when config.toml does not say otherwise. `{q}` is
 * where the encoded query goes.
 */
export const DEFAULT_SEARCH_URL = "https://duckduckgo.com/?q={q}";

/** Turns omnibox or :open input into something loadURL will accept. */
export function resolveUrl(input: string, searchUrl: string = DEFAULT_SEARCH_URL): string {
  const query = input.trim();

  if (HAS_SCHEME.test(query)) return query;

  if (LOOKS_LIKE_HOST.test(query)) return `https://${query}`;

  return searchUrl.replace("{q}", encodeURIComponent(query));
}

/** Schemes whose origin makes sense to remember per-site — http(s), the local pages, file://. */
const PERSISTABLE = new Set(["http:", "https:", "kvist:", "file:"]);

/**
 * The origin a page may be asked about, or null. Narrower than `originOf`:
 * a prompt ties a remembered decision to a site, and unnameable origins
 * parse to "null" — a prompt that cannot name an asker is no prompt.
 */
export function httpOrigin(url: string): string | null {
  let origin: string;

  try {
    origin = new URL(url).origin;
  } catch {
    return null;
  }

  return origin.startsWith("http://") || origin.startsWith("https://") ? origin : null;
}

/**
 * The origin a per-site preference (zoom level, etc.) is keyed under; null
 * for opaque origins and unremembered schemes, letting callers skip
 * persistence. `URL#origin` returns "null" for non-special schemes like
 * `kvist:`, so `kvist://newtab` is assembled by hand from protocol+host.
 */
export function originOf(url: string): string | null {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (!PERSISTABLE.has(parsed.protocol)) return null;

  // Non-special schemes have no `URL#origin`; fall back to scheme + host.
  if (parsed.origin === "null") return `${parsed.protocol}//${parsed.host}`;

  return parsed.origin;
}

/**
 * The short name of the site a URL shows: the whole host, a file's
 * name, or the scheme and host of a local page. Empty for no URL; a string
 * that does not parse is returned as it is.
 */
export function siteLabel(url: string): string {
  const trimmed = url.trim();

  if (trimmed === "") return "";
  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.host;

  if (parsed.protocol === "file:") {
    const name = parsed.pathname.split("/").findLast((part) => part !== "") ?? "";

    return name === "" ? "file://" : fileLabel(name);
  }

  if (parsed.host !== "") return `${parsed.protocol}//${parsed.host}`;

  return parsed.protocol === "about:" ? trimmed : parsed.protocol;
}

function fileLabel(part: string): string {
  try {
    // Quote literal escapes as well as direction controls so their labels cannot match.
    return decodeURIComponent(part).replace(
      /%(?=[0-9a-f]{2})|\p{Bidi_Control}/giu,
      encodeURIComponent,
    );
  } catch {
    return part;
  }
}
