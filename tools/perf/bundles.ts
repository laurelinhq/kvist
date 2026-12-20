// Sizes of the built files that bundle budgets name.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { BundleBudget } from "./budgets.ts";

interface ManifestChunk {
  readonly file: string;
  readonly imports?: ReadonlyArray<string>;
  readonly css?: ReadonlyArray<string>;
}

export type Manifest = Readonly<Record<string, ManifestChunk>>;

export class MissingBuild extends Error {}

const RENDERER = "dist/renderer";

function assets(manifest: Manifest, entry: string): Set<string> {
  const seen = new Set<string>();
  const files = new Set<string>();
  const pending = [entry];

  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const chunk = manifest[key];

    if (chunk === undefined) throw new MissingBuild(`the manifest has no entry ${key}`);
    files.add(chunk.file);

    for (const css of chunk.css ?? []) files.add(css);
    pending.push(...(chunk.imports ?? []));
  }

  return files;
}

/** Children pay for their styles and lazy component, but chrome already loaded the shared runtime. */
export function entrySize(
  manifest: Manifest,
  entry: string,
  sizeOf: (file: string) => number,
  lazy?: string,
): number {
  const files = assets(manifest, entry);

  if (lazy) {
    const loaded = assets(manifest, "index.html");

    for (const file of assets(manifest, lazy)) {
      if (!loaded.has(file)) files.add(file);
    }
  }

  return [...files].reduce((total, file) => total + sizeOf(file), 0);
}

function readManifest(root: string): Manifest {
  const path = join(root, RENDERER, ".vite", "manifest.json");

  try {
    // SAFETY: Vite writes this file from its own manifest type.
    return JSON.parse(readFileSync(path, "utf8")) as Manifest;
  } catch {
    throw new MissingBuild(`${path} is missing; run \`pnpm build\` first`);
  }
}

function fileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    throw new MissingBuild(`${path} is missing; run \`pnpm build\` first`);
  }
}

/** Size by budget name. Reads the manifest only when a budget names an entry. */
export function bundleSizes(
  root: string,
  budgets: ReadonlyArray<BundleBudget>,
): ReadonlyMap<string, number> {
  const sizes = new Map<string, number>();
  let manifest: Manifest | undefined;

  for (const budget of budgets) {
    if ("file" in budget.source) {
      sizes.set(budget.name, fileSize(join(root, budget.source.file)));
      continue;
    }

    manifest ??= readManifest(root);
    sizes.set(
      budget.name,
      entrySize(
        manifest,
        budget.source.entry,
        (file) => fileSize(join(root, RENDERER, file)),
        budget.source.lazy,
      ),
    );
  }

  return sizes;
}
