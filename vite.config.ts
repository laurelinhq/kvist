import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite-plus";
import electron from "vite-plugin-electron/simple";

/**
 * Each preload is built on its own: the plugin bundles a preload to a single
 * file, which rules out sharing one build across several entries.
 */
function preload(name: string, browserGlobal?: string, guard = browserGlobal !== undefined) {
  return {
    input: `src/preload/${name}.ts`,
    vite: {
      plugins: guard
        ? [
            {
              name: "page-script-imports",
              generateBundle() {
                for (const id of this.getModuleIds()) {
                  const file = id.replaceAll("\\\\", "/");

                  if (file.endsWith(`/src/preload/${name}.ts`)) continue;

                  if (
                    name === "page" &&
                    (id === "electron" ||
                      file.endsWith("/src/preload/page-bridge.ts") ||
                      file.endsWith("/src/preload/page-inspect.ts") ||
                      file.endsWith("/src/preload/page-menu.ts") ||
                      file.endsWith("/src/shared/perf/stats.ts") ||
                      file.endsWith("/src/shared/page-channel.ts"))
                  )
                    continue;
                  this.error(`${name} must not bundle ${id}`);
                }
              },
            } satisfies import("vite-plus").Plugin,
          ]
        : [],
      build: {
        outDir: "dist/preload",
        // Entries land in one directory, so a later build must not wipe the
        // output of an earlier one.
        emptyOutDir: false,
        // The plugin emits CommonJS but names it .mjs when the package is
        // type: module, which Electron then refuses to load as ESM.
        rolldownOptions:
          browserGlobal === undefined
            ? { output: { entryFileNames: "[name].cjs" } }
            : {
                preserveEntrySignatures: "strict" as const,
                output: {
                  format: "iife" as const,
                  name: browserGlobal,
                  entryFileNames: "[name].js",
                },
              },
      },
    },
  };
}

const restrictedImportPaths = [
  { name: "node:fs", message: "Use FileSystem from effect." },
  { name: "node:fs/promises", message: "Use FileSystem from effect." },
  {
    name: "@effect/platform-node",
    message:
      "Import the module, like @effect/platform-node/NodeServices. The index loads NodeRedis, and the packaged app has no redis.",
  },
];

const sqliteImports = {
  paths: [
    { name: "node:sqlite", message: "Query through a repository in src/main/services." },
    { name: "@effect/sql-sqlite-node", message: "Only src/main/db opens the database." },
  ],
  patterns: [
    { group: ["@effect/sql-sqlite-node/*"], message: "Only src/main/db opens the database." },
  ],
};

export default defineConfig({
  fmt: {
    ignorePatterns: [
      ".agent/**",
      ".agents/**",
      ".claude/**",
      ".codex/**",
      ".continue/**",
      ".cursor/**",
      ".gemini/**",
      ".opencode/**",
      ".pi/**",
      ".roo/**",
      ".windsurf/**",
      "tools/oxlint/anti-slop/**",
    ],
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
    ignorePatterns: [
      ".agent/**",
      ".agents/**",
      ".claude/**",
      ".codex/**",
      ".continue/**",
      ".cursor/**",
      ".gemini/**",
      ".opencode/**",
      ".pi/**",
      ".roo/**",
      ".windsurf/**",
      "tools/oxlint/anti-slop/**",
    ],
    jsPlugins: [
      { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
      { name: "anti-slop-effect", specifier: "./tools/oxlint/anti-slop/effect/index.ts" },
    ],
    rules: {
      "oxc/no-accumulating-spread": "error",
      "anti-slop/no-array-filter-map": "error",
      "anti-slop/no-reduce-accumulator-copy": "error",
      "anti-slop/require-readable-spacing": "error",
      "anti-slop-effect/no-manual-effect-error-tag": "error",
      "anti-slop-effect/no-manual-tag-comparison": "error",
      "anti-slop-effect/no-manual-tagged-construction": "error",
      "anti-slop-effect/no-service-constructor-imports": "error",
      "anti-slop-effect/prefer-effect-match": "error",
      "anti-slop/no-chained-type-assertions": "error",
      "anti-slop/no-conditional-empty-object-spread": "error",
      "anti-slop/no-known-value-widening": "error",
      "anti-slop/no-module-mocking": "error",
      "anti-slop/no-object-parameters": "error",
      "anti-slop/no-reflect-apply": "error",
      "anti-slop/no-reflect-get": "error",
      "anti-slop/no-runtime-typeof": ["error", { allowInTypeGuards: true }],
      "anti-slop/no-shape-in-symbol-names": "error",
      "anti-slop/no-unknown-parameters": "error",
      "anti-slop/no-unknown-returns": "error",
      "anti-slop/no-unknown-type-aliases": "error",
      "anti-slop/no-unsafe-dictionary-type": "error",
      "anti-slop/no-verbose-comments": "error",
      "anti-slop/no-widen-then-assert": "error",
      "anti-slop/require-safety-comment-for-type-assertion": "error",
    },
    overrides: [
      {
        // The RPC transport: a port carries protocol messages that are
        // `unknown` until the RPC layer decodes them with the group's schemas.
        files: ["src/shared/rpc/**"],
        rules: {
          "anti-slop/no-unknown-parameters": "off",
          "anti-slop/no-unknown-returns": "off",
        },
      },
      {
        // The config.toml parser is the boundary decoder these rules ask for;
        // its inputs are `unknown` and its intermediate tables open by nature.
        files: ["src/main/settings.ts", "src/main/toml-fields.ts"],
        rules: {
          "anti-slop/no-unknown-parameters": "off",
          "anti-slop/no-unsafe-dictionary-type": "off",
        },
      },
      {
        // The validation utility is the typed boundary for Schema: callers
        // hand it `unknown` precisely so it can decode, and the field-path
        // builder has to look at runtime segment shapes.
        files: ["src/main/db/validation.ts"],
        rules: {
          "anti-slop/no-unknown-parameters": "off",
          "anti-slop/no-unsafe-dictionary-type": "off",
        },
      },
      {
        // These isolated scripts use the wire types without the Effect runtime.
        files: [
          "src/preload/page.ts",
          "src/preload/page-bridge.ts",
          "src/preload/page-menu.ts",
          "src/preload/hints.ts",
          "src/preload/menu.ts",
        ],
        rules: {
          "anti-slop-effect/no-manual-tagged-construction": "off",
          "anti-slop-effect/no-manual-tag-comparison": "off",
          "anti-slop-effect/prefer-effect-match": "off",
        },
      },
      {
        files: ["src/main/services/page-bridge.ts"],
        rules: { "anti-slop/no-unknown-parameters": "off" },
      },
      {
        // Agent tooling: it turns any model into JSON and decodes JSON that
        // arrives over a socket, so its values are `unknown` by nature.
        files: [
          "src/shared/tea/inspect.ts",
          "src/main/agent/**",
          "tools/drive/**",
          "tools/perf/**",
        ],
        rules: {
          "anti-slop/no-unknown-parameters": "off",
          "anti-slop/no-unknown-returns": "off",
          "anti-slop/no-unsafe-dictionary-type": "off",
          "anti-slop/no-runtime-typeof": "off",
        },
      },
      {
        // The bridge decodes these JSON Msgs with the receiving loop's schema.
        files: ["tools/perf/kvist.ts", "tools/perf/scenarios/tabs.ts"],
        rules: { "anti-slop-effect/no-manual-tagged-construction": "off" },
      },
      {
        // A program decides; it never does. No runtime, no platform, no
        // services: only the pure modules of Effect. See internal/architecture.md.
        files: ["src/**/*.program.ts"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              paths: [
                {
                  name: "effect",
                  importNames: [
                    "Effect",
                    "Stream",
                    "Layer",
                    "Fiber",
                    "ManagedRuntime",
                    "Queue",
                    "PubSub",
                    "Context",
                  ],
                  message: "A program is pure: return Cmds and let an interpreter run them.",
                },
                { name: "electron", message: "A program never touches Electron." },
                { name: "svelte", message: "A program never touches the view." },
              ],
              patterns: [
                { group: ["node:*"], message: "A program never touches the platform." },
                { group: ["**/services/**"], message: "Programs never yield services." },
              ],
            },
          ],
        },
      },
      {
        // Time and logging go through Effect, so tests control them and one
        // logger sees everything. The kernel is where Effect meets the loop.
        files: ["src/**/*.ts"],
        excludeFiles: ["src/shared/tea/**", "**/*.test.ts"],
        rules: {
          "no-restricted-globals": [
            "error",
            { name: "setTimeout", message: "Use Effect.sleep, Schedule or a keyed Cmd." },
            { name: "setInterval", message: "Use Schedule or Stream." },
            { name: "console", message: "Use Effect.log*." },
          ],
          "no-restricted-imports": [
            "error",
            { ...sqliteImports, paths: [...restrictedImportPaths, ...sqliteImports.paths] },
          ],
        },
      },
      {
        // The loop kernel can use platform APIs, but SQLite belongs to the database layer.
        files: ["src/shared/tea/**/*.ts"],
        excludeFiles: ["**/*.test.ts"],
        rules: {
          "no-restricted-imports": ["error", sqliteImports],
        },
      },
      {
        // The database layer owns the SQLite driver. Everything else asks a
        // repository, so a query cannot slip past the plan checks in
        // src/main/db/query-plans.test.ts.
        files: ["src/main/db/**/*.ts"],
        excludeFiles: ["**/*.test.ts"],
        rules: {
          "no-restricted-imports": ["error", { paths: restrictedImportPaths }],
        },
      },
      {
        // `will-download` must pick the save path before it returns, so the
        // reservation check there is a synchronous file system call.
        files: ["src/main/services/downloads-gate.ts"],
        rules: { "no-restricted-imports": ["error", sqliteImports] },
      },
      {
        // Agent mode is decided at module load, before app ready and before
        // any runtime exists, so its profile check is a synchronous call.
        files: ["src/main/agent/mode.ts"],
        rules: { "no-restricted-imports": ["error", sqliteImports] },
      },
      {
        // Components read the model and dispatch; the client is the store's.
        files: [
          "src/renderer/**/*.svelte",
          "src/overlay/**/*.svelte",
          "src/palette/**/*.svelte",
          "src/setup/**/*.svelte",
          "src/shared/**/*.svelte",
        ],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                { group: ["**/rpc/**"], message: "Dispatch a Msg; components never call RPC." },
              ],
            },
          ],
        },
      },
      {
        // Tests stub seams with partial fakes; the casts stay SAFETY-commented.
        files: ["**/*.test.ts"],
        rules: {
          "anti-slop/no-chained-type-assertions": "off",
          "anti-slop/no-unknown-parameters": "off",
          "anti-slop/no-unknown-returns": "off",
          "anti-slop/no-unsafe-dictionary-type": "off",
          "anti-slop/no-known-value-widening": "off",
        },
      },
    ],
  },
  build: {
    outDir: "dist/renderer",
    emptyOutDir: true,
    // Keeps light-dark() native. The polyfill for older targets only hears
    // color-scheme from our own sheets, so config.css could not switch it.
    cssTarget: "chrome123",
    // `pnpm perf check` sums each document's chunks from the manifest.
    manifest: true,
    // Four documents: chrome HTML can never overlap a tab's native layer,
    // so the completion menu, the command palette and the setup wizard each
    // paint in a `WebContentsView` of their own above it.
    rollupOptions: {
      input: {
        index: "index.html",
        overlay: "overlay.html",
        palette: "palette.html",
        setup: "setup.html",
      },
    },
  },
  plugins: [
    svelte(),
    electron({
      main: {
        entry: { index: "src/main/index.ts", "adblock-refresh": "src/main/adblock-refresh.ts" },
        vite: {
          build: {
            outDir: "dist/main",
            // The adblocker has a `require.resolve` that breaks once it
            // leaves its package directory. Effect is externalized as a
            // unit: a bundled copy and the one `@effect/*` resolves would
            // hold two service registries, and services would not be found.
            rolldownOptions: {
              external: [/^@ghostery\//, "effect", /^effect\//, /^@effect\//],
            },
          },
        },
      },
      preload: [
        preload("index"),
        preload("page", undefined, true),
        preload("hints", "kvistHints"),
        preload("menu", "kvistMenu"),
      ],
    }),
  ],
});
