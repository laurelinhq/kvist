import { EventEmitter } from "node:events";
import type { MessageChannelMain, WebContents } from "electron";
import { Effect, Exit, Scope } from "effect";
import { expect, test, vi } from "vite-plus/test";
import { PAGE_CONNECT, PAGE_PORT, PAGE_REPORT } from "../../shared/page-channel";
import { PageIntent } from "../../shared/rpc/page";
import { watchPage } from "./page-bridge";

function setup() {
  const ipc = new EventEmitter();
  const mainFrame = { postMessage: vi.fn() };
  const contents = Object.assign(new EventEmitter(), { ipc, mainFrame, isDestroyed: () => false });
  const postMessage = vi.fn();
  const close = vi.fn();
  const port1 = Object.assign(new EventEmitter(), { postMessage, close });
  const channel = { port1, port2: {} };
  const receive = vi.fn();
  const scope = Scope.makeUnsafe();
  const release = () => Effect.runSync(Scope.close(scope, Exit.void));

  const send = Effect.runSync(
    Scope.provide(scope)(
      // SAFETY: the recorder provides the Electron methods this bridge calls.
      watchPage(
        contents as unknown as WebContents,
        () => channel as unknown as MessageChannelMain,
        receive,
      ),
    ),
  );

  const event = { sender: contents, senderFrame: mainFrame };

  return { contents, ipc, mainFrame, postMessage, close, receive, release, send, event };
}

const editable = PageIntent.cases.EditableChanged.make({ editable: true });

test("only the connected main document can report a page intent", () => {
  const { ipc, mainFrame, receive, event, contents, release } = setup();

  ipc.emit(PAGE_CONNECT, { ...event, senderFrame: {} }, 11);
  expect(mainFrame.postMessage).not.toHaveBeenCalled();
  ipc.emit(PAGE_CONNECT, event, 11);
  expect(mainFrame.postMessage).toHaveBeenCalledWith(PAGE_PORT, { document: 1, nonce: 11 }, [{}]);

  ipc.emit(PAGE_REPORT, { ...event, sender: {} }, { document: 1, intent: editable });
  ipc.emit(PAGE_REPORT, { ...event, senderFrame: {} }, { document: 1, intent: editable });
  ipc.emit(PAGE_REPORT, event, { document: 1, intent: { ...editable, editable: 3 } });
  expect(receive).not.toHaveBeenCalled();
  ipc.emit(PAGE_REPORT, event, { document: 1, intent: editable });
  expect(receive).toHaveBeenCalledWith(editable);

  contents.emit("did-navigate-in-page");
  ipc.emit(PAGE_REPORT, event, { document: 1, intent: editable });
  expect(receive).toHaveBeenCalledTimes(2);
  contents.emit("did-navigate");
  ipc.emit(PAGE_CONNECT, event, 12);
  ipc.emit(PAGE_REPORT, event, { document: 1, intent: editable });
  expect(receive).toHaveBeenCalledTimes(2);

  release();
  expect(ipc.listenerCount(PAGE_REPORT)).toBe(0);
});

test("disconnect fails a pending edit check without waiting for its timeout", async () => {
  const { ipc, event, send, contents, postMessage, close, release } = setup();

  expect(await Effect.runPromise(send.checkEdits())).toBe(false);
  ipc.emit(PAGE_CONNECT, event, 13);
  const check = Effect.runPromise(send.checkEdits());

  expect(postMessage).toHaveBeenCalledTimes(1);
  contents.emit("render-process-gone");
  expect(await check).toBe(false);
  expect(close).toHaveBeenCalledTimes(1);
  release();
});
