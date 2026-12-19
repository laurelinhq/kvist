// Every performance budget Kvist keeps. `pnpm perf check` reads this file.
// It imports nothing, so CI can load the copy from the base branch.

export type Platform = "darwin" | "linux" | "win32";

/**
 * A budget that is broken today. `max` stays the goal. The check fails only
 * above `ceiling`, and fails again once the number meets `max`, so the
 * waiver is removed in the change that fixes it.
 */
export interface Waiver {
  readonly issue: string;
  readonly ceiling: number;
}

interface BudgetBase {
  /** Why the limit is where it is. Change it in the same diff as the limit. */
  readonly why: string;
  readonly max: number;
  /** Replaces `max` on a platform, for a number that differs between them. */
  readonly platforms?: Readonly<Partial<Record<Platform, number>>>;
  readonly waiver?: Waiver;
}

/** Raw bytes of a built file, or of a chrome entry and everything it imports. */
export interface BundleBudget extends BudgetBase {
  readonly kind: "bundle";
  readonly name: string;
  readonly source: { readonly file: string } | { readonly entry: string };
}

/** A count from a scenario. Exact. */
export interface CountBudget extends BudgetBase {
  readonly kind: "count";
  readonly scenario: string;
  readonly metric: string;
}

/** A byte count that moves a little between runs, for example IPC payloads. */
export interface BytesBudget extends BudgetBase {
  readonly kind: "bytes";
  readonly scenario: string;
  readonly metric: string;
  /** Share of `max` allowed on top of it. */
  readonly tolerance?: number;
}

/** A timing or memory number. It gates only on the named machine. */
export interface MachineBudget extends BudgetBase {
  readonly kind: "machine";
  readonly machine: MachineName;
  readonly scenario: string;
  readonly metric: string;
}

/** Full-table scans in the plan of one repository statement. */
export interface QueryBudget extends BudgetBase {
  readonly kind: "query";
  readonly statement: string;
}

export type Budget = BundleBudget | CountBudget | BytesBudget | MachineBudget | QueryBudget;

export interface MachineProfile {
  readonly platform: Platform;
  readonly cpu: RegExp;
  readonly memoryGb: number;
}

/** Named after the hardware, so anyone with the same machine can use a profile. */
export const MACHINES = {
  "macos-m1-max-64gb": { platform: "darwin", cpu: /Apple M1 Max/, memoryGb: 64 },
} as const satisfies Readonly<Record<string, MachineProfile>>;

export type MachineName = keyof typeof MACHINES;

const KIB = 1024;
const MIB = KIB * KIB;

const bundleFile = (name: string, file: string, max: number, why: string): BundleBudget => ({
  kind: "bundle",
  name,
  source: { file },
  max,
  why,
});

const bundleEntry = (name: string, entry: string, max: number, why: string): BundleBudget => ({
  kind: "bundle",
  name,
  source: { entry },
  max,
  why,
});

const count = (scenario: string, metric: string, max: number, why: string): CountBudget => ({
  kind: "count",
  scenario,
  metric,
  max,
  why,
});

const machine = (
  scenario: string,
  metric: string,
  max: number,
  why: string,
  waiver?: Waiver,
): MachineBudget => {
  const budget: MachineBudget = {
    kind: "machine",
    machine: "macos-m1-max-64gb",
    scenario,
    metric,
    max,
    why,
  };

  return waiver === undefined ? budget : { ...budget, waiver };
};

const zeroScanOperations = [
  "history.record",
  "history.retitle",
  "history.recent",
  "bookmarks.add",
  "bookmarks.remove",
  "bookmarks.removeUrl",
  "bookmarks.get",
  "bookmarks.has",
  "bookmarks.urls",
  "bookmarks.changes",
  "session.save",
  "session.clear",
  "session.load",
  "zoom.get",
  "zoom.set",
] as const;

export const BUDGETS: ReadonlyArray<Budget> = [
  bundleFile("main", "dist/main/index.js", 470 * KIB, "Main's own code. Effect is external."),
  {
    ...bundleFile(
      "page-preload",
      "dist/preload/page.cjs",
      10 * KIB,
      "Every tab loads this file. It should hold only what every tab needs.",
    ),
    waiver: { issue: "KVI-89", ceiling: 165 * KIB },
  },
  bundleFile("preload-chrome", "dist/preload/index.cjs", KIB, "A port forwarder."),
  bundleFile("preload-overlay", "dist/preload/overlay.cjs", KIB, "A port forwarder."),
  bundleFile("preload-palette", "dist/preload/palette.cjs", KIB, "A port forwarder."),
  bundleFile("preload-setup", "dist/preload/setup.cjs", KIB, "A port forwarder."),
  bundleEntry("chrome", "index.html", 310 * KIB, "The chrome loads this on every launch."),
  bundleEntry("overlay", "overlay.html", 255 * KIB, "The completion overlay, made on first use."),
  bundleEntry("palette", "palette.html", 260 * KIB, "The command palette, made on first use."),
  bundleEntry("setup", "setup.html", 270 * KIB, "The setup wizard, made on first run."),

  count(
    "startup",
    "webContents.count",
    2,
    "The chrome and the first tab. Overlays wait for first use.",
  ),
  count("idle", "webContents.count", 2, "The chrome and one blank tab."),
  count("tabs-10", "webContents.count", 12, "The chrome, the first tab and ten more."),
  count("tabs-10", "tab.created.count", 10, "One tab view for each tab opened."),
  count("tabs-10", "hidden.visible.count", 0, "A hidden tab must report itself hidden."),
  count("tabs-10", "hidden.raf.count", 0, "A hidden tab paints no frames."),
  count("restore-50", "webContents.count", 2, "Restore makes the chrome and the active tab only."),
  count("restore-50", "tab.created.count", 1, "Restore makes one tab view. The rest stay dormant."),
  count("keys", "loop.main.update.count", 400, "Two Msgs in main for each key press."),
  count("keys", "loop.main.cmd.count", 200, "One Cmd in main for each key press."),
  count(
    "keys",
    "loop.page.update.count",
    202,
    "One Msg in the page for each key, and two to start.",
  ),
  count("keys", "ipc.page.out.messages", 2, "A burst of keys sends the page no state."),
  count("churn-500", "webContents.delta.count", 0, "Closing a tab frees its webContents."),
  count("churn-500", "processes.delta.count", 0, "Closing a tab frees its process."),
  {
    kind: "bytes",
    scenario: "tabs-10",
    metric: "ipc.chrome.snapshot.bytes",
    max: 66 * KIB,
    platforms: { linux: 60 * KIB },
    why: "Every change sends the chrome a full snapshot. KVI-96 sends patches.",
  },
  {
    kind: "bytes",
    scenario: "restore-50",
    metric: "ipc.chrome.snapshot.bytes",
    max: 33.5 * KIB,
    why: "Restoring 50 tabs sends the chrome a few full snapshots. KVI-96 sends patches.",
  },

  machine("startup", "startup.first-tab-loaded", 1_500, "A browser should open in under 1.5 s."),
  machine(
    "idle",
    "memory.main",
    130 * MIB,
    "Node, the app code and the ad-block engine. Idle is 121 MB.",
  ),
  machine("idle", "memory.chrome", 36 * MIB, "The chrome's renderer. Idle is 32 MB."),
  machine("idle", "memory.tab", 33 * MIB, "A blank tab's renderer. Idle is 29 MB."),
  machine(
    "idle",
    "memory.total",
    340 * MIB,
    "Every process. The GPU process swings with the display, from 102 to 136 MB.",
  ),
  machine("idle", "eld.p99", 10, "Main's thread is the UI thread. Input waits when it is busy."),
  machine("tabs-50", "memory.tab.mean", 25 * MIB, "A light tab costs about 22 MB."),
  machine("tabs-50", "eld.p99", 10, "Fifty open tabs must not make main busy."),
  machine("restore-50", "eld.max", 50, "Lazy restore keeps main free."),
  machine("keys", "keys.update.p99", 1, "Main's `update` must answer a key at once."),
  machine("keys", "keys.screen.p50", 8, "A key reaches the screen within one frame at 120 Hz."),
  machine("heavy", "adblock.beforeRequest.p99", 0.5, "Every request waits on main."),
  machine(
    "churn-500",
    "memory.delta.main",
    40 * MIB,
    "Main keeps caches after 500 tabs. With ad blocking it settles near 32 MB, not higher.",
  ),
  machine(
    "churn-500",
    "heap.delta.main.used",
    8 * MIB,
    "The JS heap after churn and a collection. A leak shows here first. It is 4.6 MB today.",
  ),
  machine("history-100k", "completion.omnibox.p50", 30, "One omnibox query at 100k rows."),
  machine("history-100k", "completion.omnibox.p99", 30, "One omnibox query at 100k rows.", {
    issue: "KVI-94",
    ceiling: 80,
  }),
  machine("history-100k", "eld.p99", 10, "Typing must not hold main's thread.", {
    issue: "KVI-94",
    ceiling: 30,
  }),
  machine("history-100k", "eld.max", 50, "Typing must not hold main's thread.", {
    issue: "KVI-94",
    ceiling: 120,
  }),
  machine(
    "keys",
    "keys.screen.p99",
    16.7,
    "The slowest key reaches the screen within one frame at 60 Hz.",
    {
      issue: "KVI-98",
      ceiling: 30,
    },
  ),

  ...zeroScanOperations.map((statement): QueryBudget => ({
    kind: "query",
    statement,
    max: 0,
    why: "This operation does not need a full table scan.",
  })),
  {
    kind: "query",
    statement: "history.search",
    max: 0,
    why: "History grows without limit. A search must use an index.",
    waiver: { issue: "KVI-94", ceiling: 1 },
  },
  {
    kind: "query",
    statement: "bookmarks.search",
    max: 1,
    why: "A person curates bookmarks by hand, so the table stays small. A substring search reads it all.",
  },
  {
    kind: "query",
    statement: "bookmarks.list",
    max: 1,
    why: "Lists every bookmark, newest first. The table is small by design.",
  },
  {
    kind: "query",
    statement: "zoom.all",
    max: 1,
    why: "Loads every saved zoom level once, at startup.",
  },
];
