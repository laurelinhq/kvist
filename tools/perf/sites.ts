// The pages `pnpm perf` serves. Each is generated from a fixed seed, so every
// run and every commit loads the same bytes.

/** A small, fast PRNG (mulberry32): the same seed always gives the same sequence. */
export function random(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;

    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS =
  "kvist branch leaf root bark moss fern pine birch rowan alder willow spruce lichen stone river lake ridge field meadow trail cabin smoke ember frost snow thaw spring summer harvest".split(
    " ",
  );

function words(next: () => number, count: number): string {
  const out: string[] = [];

  for (let i = 0; i < count; i++) out.push(WORDS[Math.floor(next() * WORDS.length)]!);

  return out.join(" ");
}

export interface Resource {
  readonly type: string;
  readonly body: string;
}

const html = (body: string): Resource => ({ type: "text/html; charset=utf-8", body });

/** A light page with its own title, for opening many tabs. */
export function lightPage(n: number): Resource {
  const next = random(1000 + n);

  return html(`<!doctype html>
<html><head><meta charset="utf-8"><title>Page ${n}: ${words(next, 3)}</title>
<style>body{font:16px/1.5 system-ui;max-width:40em;margin:2em auto}</style></head>
<body><h1>Page ${n}</h1>${Array.from({ length: 8 }, () => `<p>${words(next, 60)}</p>`).join("\n")}
<p><a href="/page/${n + 1}">next</a></p></body></html>`);
}

/** A tall page to scroll with `j`. */
export function longPage(): Resource {
  const next = random(7);

  const sections = Array.from(
    { length: 400 },
    (_, i) => `<h2 id="s${i}">Section ${i}</h2><p>${words(next, 80)}</p>`,
  );

  return html(`<!doctype html>
<html><head><meta charset="utf-8"><title>Long page</title>
<style>body{font:16px/1.6 system-ui;max-width:42em;margin:2em auto}</style></head>
<body>${sections.join("\n")}</body></html>`);
}

/** How big the heavy page is. Changing these changes every heavy-page number. */
const HEAVY = { nodes: 10_000, images: 300, scriptKb: 1500, styleKb: 200 } as const;

/** An SVG image that differs per index, so the cache cannot share one decode. */
export function image(n: number): Resource {
  const next = random(5000 + n);
  const hue = Math.floor(next() * 360);

  const circles = Array.from(
    { length: 12 },
    () =>
      `<circle cx="${Math.floor(next() * 200)}" cy="${Math.floor(next() * 120)}" r="${Math.floor(next() * 30) + 4}" fill="hsl(${Math.floor(next() * 360)} 60% 50%)"/>`,
  );

  return {
    type: "image/svg+xml",
    body: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="hsl(${hue} 40% 85%)"/>${circles.join("")}</svg>`,
  };
}

/** About `scriptKb` of functions, all run once, so V8 parses, compiles and keeps them. */
export function heavyScript(): Resource {
  const next = random(11);
  const parts: string[] = ["window.__kvistHeavy = [];"];
  let size = 0;

  for (let i = 0; size < HEAVY.scriptKb * 1024; i++) {
    const a = Math.floor(next() * 1000);
    const b = Math.floor(next() * 1000);

    const part = `function f${i}(x){const t=[${a},${b},${a ^ b}];let s=0;for(let i=0;i<t.length;i++){s+=(t[i]*x)%${a + 7};}return s+"${words(next, 6)}".length;}\nwindow.__kvistHeavy.push(f${i}(${i}));`;

    size += part.length;
    parts.push(part);
  }

  return { type: "text/javascript", body: parts.join("\n") };
}

/** About `styleKb` of class rules, most of them matching nothing. */
export function heavyStyle(): Resource {
  const next = random(13);
  const rules: string[] = [];
  let size = 0;

  for (let i = 0; size < HEAVY.styleKb * 1024; i++) {
    const rule = `.c${i} > .d${i % 97}:not(.e${i % 13}){color:hsl(${Math.floor(next() * 360)} 50% 40%);margin:${i % 7}px;padding:${i % 5}px}`;

    size += rule.length;
    rules.push(rule);
  }

  return { type: "text/css", body: rules.join("\n") };
}

/** Requests that the prebuilt ads-and-tracking lists block, so the blocker has work to do. */
export const AD_PATHS = ["/gpt.js", "/prebid.js", "/piwik.js", "/matomo.js", "/pixel.gif"] as const;

/**
 * A big page: deep DOM, many images, a large script and stylesheet, and a few
 * ad-like requests. Those go to `adOrigin`, another host for the same server,
 * so filters marked third-party apply.
 */
export function heavyPage(adOrigin: string): Resource {
  const next = random(17);
  const rows: string[] = [];
  const perRow = 10;

  for (let i = 0; i < HEAVY.nodes / perRow; i++) {
    const cells = Array.from(
      { length: perRow - 2 },
      (_, j) => `<span class="c${i * perRow + j}">${words(next, 2)}</span>`,
    );

    rows.push(`<li class="c${i}"><b>${i}</b>${cells.join("")}</li>`);
  }

  const images = Array.from(
    { length: HEAVY.images },
    (_, i) => `<img src="/img/${i}.svg" width="200" height="120" alt="">`,
  );

  const ads = AD_PATHS.map((path) =>
    path.endsWith(".js")
      ? `<script async src="${adOrigin}${path}"></script>`
      : `<img src="${adOrigin}${path}?track=1" width="1" height="1" alt="">`,
  );

  return html(`<!doctype html>
<html><head><meta charset="utf-8"><title>Heavy page</title>
<link rel="stylesheet" href="/heavy.css">
<style>body{font:14px/1.4 system-ui;margin:1em}img{margin:2px}</style></head>
<body><h1>Heavy page</h1>
<div class="ad-banner adsbygoogle" id="ad-slot">ad</div>
<section>${images.join("")}</section>
<ul>${rows.join("\n")}</ul>
${ads.join("\n")}
<script src="/heavy.js"></script></body></html>`);
}

/** A tiny answer for an ad-like path the blocker let through. */
export function adResource(path: string): Resource {
  return path.endsWith(".js")
    ? { type: "text/javascript", body: "window.__kvistAd = true;" }
    : { type: "image/gif", body: "GIF89a" };
}
