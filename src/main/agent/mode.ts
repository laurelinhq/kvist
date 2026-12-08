import { app, type WebContents } from "electron";
import { Effect } from "effect";

/**
 * Agent mode lets `pnpm drive` run Kvist in the background while someone
 * works in other apps. A packaged build never enters it.
 */
export const agentMode = process.env.KVIST_AGENT === "1" && !app.isPackaged;

/** Tells a chrome-side document it runs in agent mode. */
export const agentDocumentQuery: Readonly<Record<string, string>> = agentMode
  ? { "kvist-agent": "1" }
  : {};

/** Tells a tab's preload it runs in agent mode. */
export const agentPagePreferences: { readonly additionalArguments?: string[] } = agentMode
  ? { additionalArguments: ["--kvist-agent"] }
  : {};

/** The switches that keep Chromium rendering a window nobody is looking at. */
const RENDER_IN_BACKGROUND = [
  "disable-renderer-backgrounding",
  "disable-backgrounding-occluded-windows",
  "disable-background-timer-throttling",
];

/** Attaches CDP, which `eval` reuses, and makes DOM focus events fire in the background. */
async function emulateFocus(contents: WebContents): Promise<void> {
  if (!contents.debugger.isAttached()) contents.debugger.attach("1.3");
  await contents.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
}

function prepare(contents: WebContents): void {
  contents.setBackgroundThrottling(false);
  emulateFocus(contents).catch((error: unknown) =>
    Effect.runFork(Effect.logWarning("agent mode: focus emulation failed", error)),
  );
}

/** Must run before app ready, for the command-line switches. Does nothing outside agent mode. */
export function applyAgentMode(): void {
  if (!agentMode) return;

  for (const name of RENDER_IN_BACKGROUND) app.commandLine.appendSwitch(name);

  // An accessory app has no dock icon and is never activated by showing a window.
  if (process.platform === "darwin") {
    void app.whenReady().then(() => app.setActivationPolicy("accessory"));
  }

  app.on("web-contents-created", (_event, contents) => prepare(contents));
}
