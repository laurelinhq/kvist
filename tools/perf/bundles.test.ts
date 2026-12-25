import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "vite-plus/test";
import type { BundleBudget } from "./budgets.ts";
import { bundleSizes, entrySize, type Manifest, MissingBuild } from "./bundles.ts";

const preload: BundleBudget = {
  kind: "bundle",
  name: "preload",
  source: { file: "dist/preload/page.cjs" },
  max: 1000,
  why: "test",
};

const renderer: BundleBudget = {
  kind: "bundle",
  name: "chrome",
  source: { entry: "index.html" },
  max: 1000,
  why: "test",
};

function withBuild(files: Readonly<Record<string, string>>, run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "kv-perf-bundle-"));

  try {
    for (const [name, contents] of Object.entries(files)) {
      const path = join(root, name);

      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, contents);
    }

    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("entry size counts each eager asset once across shared imports and cycles", () => {
  const entry = {
    file: "entry.js",
    css: ["base.css"],
    imports: ["left", "right"],
    dynamicImports: ["lazy"],
  };

  const manifest: Manifest = {
    "index.html": entry,
    left: { file: "left.js", imports: ["shared"], css: ["base.css"] },
    right: { file: "right.js", imports: ["shared"], css: ["theme.css"] },
    shared: { file: "shared.js", imports: ["left"], css: ["theme.css"] },
    lazy: { file: "lazy.js" },
  };

  const sizes = new Map([
    ["entry.js", 11],
    ["left.js", 23],
    ["right.js", 37],
    ["shared.js", 41],
    ["base.css", 53],
    ["theme.css", 67],
  ]);

  expect(
    entrySize(manifest, "index.html", (file) => {
      const size = sizes.get(file);

      if (size === undefined) throw new Error(`unexpected file: ${file}`);

      return size;
    }),
  ).toBe(232);
});

test("a child pays for its stylesheet, component and lazy dependencies, not chrome twice", () => {
  const manifest: Manifest = {
    "index.html": { file: "index.js", imports: ["runtime"] },
    runtime: { file: "runtime.js" },
    "overlay.html": { file: "overlay.css" },
    menu: { file: "menu.js", imports: ["runtime"] },
    overlay: { file: "overlay.js", imports: ["index.html", "menu"] },
  };

  expect(entrySize(manifest, "overlay.html", () => 1, "overlay")).toBe(3);
  expect(() => entrySize(manifest, "overlay.html", () => 1, "missing")).toThrow(MissingBuild);
});

test("entry size rejects a missing transitive import instead of undercounting", () => {
  const manifest = { "index.html": { file: "entry.js", imports: ["missing-chunk"] } };

  expect(() => entrySize(manifest, "index.html", () => 10)).toThrow(MissingBuild);
  expect(() => entrySize(manifest, "index.html", () => 10)).toThrow("missing-chunk");
});

test("file-only budgets measure bytes without needing a renderer manifest", () => {
  withBuild({ "dist/preload/page.cjs": "é!" }, (root) => {
    expect(bundleSizes(root, [preload])).toEqual(new Map([["preload", 3]]));
  });
});

test("bundle sizes resolve renderer assets relative to dist/renderer", () => {
  const manifest: Manifest = {
    "index.html": { file: "assets/chrome.js", css: ["assets/chrome.css"] },
  };

  withBuild(
    {
      "dist/preload/page.cjs": "preload",
      "dist/renderer/.vite/manifest.json": JSON.stringify(manifest),
      "dist/renderer/assets/chrome.js": "js",
      "dist/renderer/assets/chrome.css": "css",
    },
    (root) => {
      expect(bundleSizes(root, [preload, renderer])).toEqual(
        new Map([
          ["preload", 7],
          ["chrome", 5],
        ]),
      );
    },
  );
});

test.each([
  ["missing", undefined],
  ["malformed", "invalid json"],
])("a %s renderer manifest gives a rebuild diagnostic", (_state, manifest) => {
  withBuild(
    manifest === undefined ? {} : { "dist/renderer/.vite/manifest.json": manifest },
    (root) => {
      const measure = () => bundleSizes(root, [renderer]);

      expect(measure).toThrow(MissingBuild);
      expect(measure).toThrow(/manifest\.json.*pnpm build/);
    },
  );
});

test("a manifest pointing at a missing output gives a rebuild diagnostic", () => {
  withBuild(
    {
      "dist/renderer/.vite/manifest.json": JSON.stringify({
        "index.html": { file: "assets/missing.js" },
      }),
    },
    (root) => {
      const measure = () => bundleSizes(root, [renderer]);

      expect(measure).toThrow(MissingBuild);
      expect(measure).toThrow(/missing\.js.*pnpm build/);
    },
  );
});
