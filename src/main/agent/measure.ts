import { app, contentTracing, type ProcessMetric } from "electron";
import { DOCUMENT_NAMES, documentContents, type Surfaces } from "./targets";

/** One process, as `pnpm perf` reads it. The runner measures its memory from outside. */
export interface ProcessInfo {
  readonly pid: number;
  readonly type: ProcessMetric["type"];
  /** What it counts as in results: main, gpu, network, utility, a document name, tab or renderer. */
  readonly kind: string;
  /** The surfaces it renders, such as `chrome` or `tab:3`. Empty for a process that renders none. */
  readonly roles: ReadonlyArray<string>;
  readonly serviceName: string | null;
  readonly cpuPercent: number;
}

function kindOf(metric: ProcessMetric, roles: ReadonlyArray<string>): string {
  const [first] = roles;

  if (first !== undefined) return first.startsWith("tab:") ? "tab" : first;

  switch (metric.type) {
    case "Browser":
      return "main";
    case "GPU":
      return "gpu";
    case "Utility":
      return metric.serviceName?.includes("network") === true ? "network" : "utility";
    case "Tab":
      return "renderer";
    default:
      return metric.type.toLowerCase();
  }
}

/** Every process Electron knows, with the documents and tabs each renders. */
export function processes(surfaces: Surfaces): ReadonlyArray<ProcessInfo> {
  const roles = new Map<number, string[]>();

  const add = (contents: Electron.WebContents | undefined, role: string): void => {
    if (contents === undefined || contents.isDestroyed()) return;
    const pid = contents.getOSProcessId();

    roles.set(pid, [...(roles.get(pid) ?? []), role]);
  };

  for (const name of DOCUMENT_NAMES) add(documentContents(surfaces, name), name);

  for (const id of surfaces.tabIds()) add(surfaces.tab(id), `tab:${id}`);

  return app.getAppMetrics().map((metric) => {
    const rendered = roles.get(metric.pid) ?? [];

    return {
      pid: metric.pid,
      type: metric.type,
      kind: kindOf(metric, rendered),
      roles: rendered,
      serviceName: metric.serviceName ?? null,
      cpuPercent: metric.cpu.percentCPUUsage,
    };
  });
}

/** What a trace records unless asked otherwise: enough for Perfetto's main views. */
const TRACE_CATEGORIES = [
  "devtools.timeline",
  "disabled-by-default-devtools.timeline",
  "disabled-by-default-devtools.timeline.frame",
  "toplevel",
  "blink",
  "cc",
  "gpu",
  "v8",
  "loading",
  "navigation",
  "ipc",
  "renderer.scheduler",
  "electron",
];

/** Starts a trace; `categories` is a comma-separated list. */
export const startTrace = (categories: string | undefined): Promise<void> =>
  contentTracing.startRecording({
    included_categories: categories?.split(",") ?? TRACE_CATEGORIES,
  });

/** Stops the trace and writes it to `path`; resolves to where it landed. */
export const stopTrace = (path: string | undefined): Promise<string> =>
  contentTracing.stopRecording(path);
