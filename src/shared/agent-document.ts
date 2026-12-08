/** Main loads a chrome-side document with this query in agent mode (`src/main/agent/mode.ts`). */
export const agentDocument = (): boolean =>
  new URLSearchParams(globalThis.location.search).has("kvist-agent");
