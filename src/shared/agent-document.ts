import type { Inspection } from "./tea/inspect";

/** Main loads a chrome-side document with these queries in agent mode (`src/main/agent/mode.ts`). */
const query = (): URLSearchParams => new URLSearchParams(globalThis.location.search);

export const agentDocument = (): boolean => query().has("kvist-agent");

/** Whether this document was loaded for `pnpm perf`. */
export const perfDocument = (): boolean => query().has("kvist-perf");

/** How much this document's loop records for `pnpm drive` and `pnpm perf`. */
export function documentInspection(): Inspection {
  if (perfDocument()) return "lean";

  return agentDocument() ? "full" : "off";
}
