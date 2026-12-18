import { expect, test, vi } from "vite-plus/test";
import { Effect, Exit, Scope } from "effect";
import { EventEmitter } from "node:events";
import { TabFreeze } from "./tab-freeze";
import { settingsOwner } from "./tab-views";
import { Cmd, init, Msg, update } from "./features/tabs/tabs.program";
import { readTab, savedHistory } from "./session-state";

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
  expect(thawed).toHaveBeenLastCalledWith(false);
  expect(client.sendCommand).toHaveBeenCalledTimes(1);
  expect(client.isAttached()).toBe(true);
});

test.each([false, true])(
  "a rejected resume can be retried with shared debugger=%s",
  async (shared) => {
    const { client, freezer, page, thawed, retire } = fixture(shared);

    if (shared) client.attach();
    await freezer.set(true);
    client.sendCommand
      .mockRejectedValueOnce(new Error("first"))
      .mockRejectedValueOnce(new Error("second"));
    await freezer.set(false);

    expect(thawed.mock.calls).toEqual([[false]]);
    expect(client.sendCommand).toHaveBeenCalledTimes(3);
    expect(client.isAttached()).toBe(true);
    expect(client.listenerCount("detach")).toBe(1);

    await freezer.set(false);
    expect(thawed.mock.calls).toEqual([[false], [true]]);
    expect(client.sendCommand).toHaveBeenLastCalledWith("Page.setWebLifecycleState", {
      state: "active",
    });
    expect(client.isAttached()).toBe(shared);
    expect(client.listenerCount("detach")).toBe(0);

    if (shared) expect(page.setBackgroundThrottling).toHaveBeenLastCalledWith(false);
    retire();
  },
);

test("canceling a queued freeze acknowledges thaw without touching Chromium", async () => {
  const { client, freezer, thawed, retire } = fixture();
  const queued = freezer.set(true);
  await freezer.set(false);
  await queued;
  expect(thawed.mock.calls).toEqual([[true]]);
  expect(client.sendCommand).not.toHaveBeenCalled();
  retire();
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

test("a duplicate settings navigation wakes the original tab with its history, not its neighbour", () => {
  const url = "kvist://settings/";

  const history = savedHistory(url, {
    entries: [
      { url: "https://before.example/", title: "Before" },
      { url, title: "Settings" },
    ],
    index: 1,
  });

  expect(history).not.toBeNull();

  const { model } = update(
    Msg.cases.SessionTabsRestored.make({
      tabs: [
        { ...readTab(url), history },
        readTab("https://neighbour.example/"),
        readTab("https://example.com/"),
      ],
      activeIndex: 2,
      lazy: true,
    }),
    init,
  );

  expect(settingsOwner(model.snapshots)).toBe(1);
  expect(settingsOwner(model.snapshots, 1)).toBeUndefined();
  const owner = settingsOwner(model.snapshots, 3);
  expect(owner).toBe(1);
  const result = update(Msg.cases.TabDiscarded.make({ id: 3, activate: owner! }), model);

  expect(result.model.activeId).toBe(1);
  expect(result.model.order).toEqual([1, 2]);
  expect(result.model.closed).toEqual([]);
  expect(result.cmds.filter(Cmd.guards.CreateTabView)).toEqual([
    Cmd.cases.CreateTabView.make({ id: 1, url, history: history!, restored: true }),
  ]);
});
