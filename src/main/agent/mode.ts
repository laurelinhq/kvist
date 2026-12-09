import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, type WebContents } from "electron";
import { configDir, dataDir } from "../paths";
import { AGENT_PROFILE_MARKER } from "./protocol";

/** Asked for: `KVIST_AGENT=1` on a dev build. */
export const agentRequested = process.env.KVIST_AGENT === "1" && !app.isPackaged;

/** Both roots carry the marker `pnpm drive` writes, so neither is an everyday profile. */
const isolated = [configDir, dataDir].every((dir) => existsSync(join(dir, AGENT_PROFILE_MARKER)));

/**
 * Agent mode lets `pnpm drive` run Kvist in the background while someone
 * works in other apps. Decided before anything changes how the app
 * activates or relaunches, so an everyday profile never enters it.
 */
export const agentMode = agentRequested && isolated;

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

/**
 * Must run before app ready, for the command-line switches. Does nothing
 * outside agent mode. `failed` hears a webContents whose focus emulation
 * could not start.
 */
export function applyAgentMode(failed: (error: unknown) => void): void {
  if (!agentMode) return;

  for (const name of RENDER_IN_BACKGROUND) app.commandLine.appendSwitch(name);

  // An accessory app has no dock icon and is never activated by showing a window.
  if (process.platform === "darwin") {
    void app.whenReady().then(() => app.setActivationPolicy("accessory"));
  }

  app.on("web-contents-created", (_event, contents) => {
    contents.setBackgroundThrottling(false);
    emulateFocus(contents).catch(failed);
  });
}
