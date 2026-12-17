import { expect, test, vi } from "vite-plus/test";
import { Effect, Exit, Scope } from "effect";
import { EventEmitter } from "node:events";
import { TabFreeze } from "./tab-freeze";
import { allowSettingsNavigation } from "./tab-views";

function fixture(shareAgent = false) {
  const scope = Scope.makeUnsafe();
  const retire = () => Effect.runSync(Scope.close(scope, Exit.void));
  let attached = false;

  const client = Object.assign(new EventEmitter(), {
    isAttached: () => attached,
    attach: vi.fn(() => {
      attached = true;
    }),
    detach: vi.fn(() => {
      attached = false;
    }),
    sendCommand: vi.fn(async (_method: string, _params: { state: string }) => {}),
  });

  const thawed = vi.fn();

  const page = {
    debugger: client,
    isDestroyed: () => false,
    isDevToolsOpened: vi.fn(() => false),
    setBackgroundThrottling: vi.fn(),
  };

  // SAFETY: this fake implements only the debugger commands used by the tab freezer.
  const freezer = new TabFreeze(page as unknown as Electron.WebContents, shareAgent, thawed, scope);

  return { client, page, freezer, thawed, retire };
}

test("freezing never steals DevTools or a foreign debugger", async () => {
  const { client, page, freezer, thawed, retire } = fixture();
  page.isDevToolsOpened.mockReturnValueOnce(true);
  await freezer.set(true);
  expect(client.attach).not.toHaveBeenCalled();
  client.attach();
  await freezer.set(true);
  retire();
  expect(client.detach).not.toHaveBeenCalled();
  expect(client.sendCommand).not.toHaveBeenCalled();
  expect(thawed).toHaveBeenCalledTimes(2);
});

test("a failed freeze releases only our attachment and clears the state", async () => {
  const { client, freezer, thawed } = fixture();
  client.sendCommand.mockRejectedValueOnce(new Error("unsupported"));
  await freezer.set(true);
  expect(thawed).toHaveBeenCalledOnce();
  expect(client.detach).toHaveBeenCalledOnce();
  await freezer.set(true);
  await freezer.set(false);
  expect(client.sendCommand).toHaveBeenLastCalledWith("Page.setWebLifecycleState", {
    state: "active",
  });
  expect(client.listenerCount("detach")).toBe(0);
});

test("a debugger attached after an unexpected detach remains untouched", async () => {
  const { client, freezer, retire, thawed } = fixture();
  await freezer.set(true);
  client.detach();
  client.emit("detach");
  client.attach();
  await freezer.set(false);
  retire();
  expect(thawed).toHaveBeenCalled();
  expect(client.sendCommand).toHaveBeenCalledTimes(1);
  expect(client.isAttached()).toBe(true);
});

test("a view retired before a queued freeze never attaches", async () => {
  const { client, freezer, retire } = fixture();
  const pending = freezer.set(true);
  retire();
  await pending;
  expect(client.attach).not.toHaveBeenCalled();
});

test("closing the tab scope releases the debugger and restores Drive throttling", async () => {
  for (const share of [false, true]) {
    const { client, freezer, page, retire } = fixture(share);

    if (share) client.attach();
    await freezer.set(true);
    expect(client.listenerCount("detach")).toBe(1);
    retire();
    expect(client.listenerCount("detach")).toBe(0);
    expect(client.isAttached()).toBe(share);

    if (share) expect(page.setBackgroundThrottling).toHaveBeenLastCalledWith(false);
  }
});

const tab = (id: number, url: string) => ({
  id,
  snapshot: () => ({ url }),
  suppressSettingsLeave: vi.fn(),
});

test("a duplicate settings navigation discards itself and activates the owner", () => {
  const duplicate = tab(2, "https://example.com");
  const owner = tab(1, "kvist://settings");
  const discard = vi.fn();
  const activate = vi.fn();

  expect(allowSettingsNavigation(2, [owner, duplicate], discard, activate)).toBe(false);
  expect(duplicate.suppressSettingsLeave).toHaveBeenCalledOnce();
  expect(discard).toHaveBeenCalledWith(2);
  expect(activate).toHaveBeenCalledWith(1);
});
