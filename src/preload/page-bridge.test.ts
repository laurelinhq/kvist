import { EventEmitter } from "node:events";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { PAGE_CONNECT, PAGE_PORT, PAGE_REPORT } from "../shared/page-channel";
import { type PageBatch, type PageCommand, PageEvent, PageIntent } from "../shared/rpc/page";
import { connectPage } from "./page-bridge";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a failed command does not skip later commands or the acknowledgment", async () => {
  vi.stubGlobal("__kvistPage", undefined);
  const logError = vi.spyOn(console, "error").mockImplementation(() => {});
  const ipc = Object.assign(new EventEmitter(), { send: vi.fn() });
  const scroll = PageEvent.cases.ScrollRequested.make({ command: "bottom" });
  const check = PageEvent.cases.TabUnloadCheckRequested.make({ request: 17 });

  const receive = vi.fn(({ event }: PageCommand) => {
    if (PageEvent.guards.ScrollRequested(event)) throw new Error("scroll failed");
  });

  const channel = new MessageChannel();

  try {
    connectPage(ipc, receive, vi.fn());
    expect(ipc.send).toHaveBeenCalledWith(PAGE_CONNECT, expect.any(Number));
    const nonce = ipc.send.mock.calls[0]?.[1];

    ipc.emit(PAGE_PORT, { ports: [channel.port1] }, { nonce, document: 1 });
    channel.port2.postMessage({
      commands: [{ event: scroll }, { event: check }],
      batch: 2,
    } satisfies PageBatch);

    await vi.waitFor(() => {
      expect(receive.mock.calls).toEqual([[{ event: scroll }], [{ event: check }]]);
      expect(ipc.send).toHaveBeenCalledWith(PAGE_REPORT, {
        document: 1,
        intent: PageIntent.cases.PageBatchApplied.make({ batch: 2 }),
      });
    });
    expect(logError).toHaveBeenCalledOnce();
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
});
