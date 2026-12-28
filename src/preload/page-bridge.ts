import type { IpcRenderer } from "electron";
import type {
  PageBatch,
  PageFeature,
  PageHandler,
  PageIntent,
  PageReceiver,
  PageReporter,
} from "../shared/rpc/page";

import { PAGE_CONNECT, PAGE_PORT, PAGE_REPORT } from "../shared/page-channel";

type PortListener = (
  event: Electron.IpcRendererEvent,
  response: { nonce: number; document: number },
) => void;

interface PageIpc extends Pick<IpcRenderer, "send"> {
  on(channel: string, listener: PortListener): void;
  off(channel: string, listener: PortListener): void;
}

export function connectPage(
  ipc: PageIpc,
  receive: PageReceiver,
  installMenu: (handler: PageReceiver) => void,
) {
  const pending: PageIntent[] = [];
  let nonce: number | undefined;
  let documentId: number | undefined;
  let commands: MessagePort | undefined;

  const send = (intent: PageIntent): void => {
    if (documentId === undefined) pending.push(intent);
    else ipc.send(PAGE_REPORT, { document: documentId, intent });
  };

  const connected: PortListener = (event, response) => {
    const [port] = event.ports;

    if (port === undefined) return;

    if (response.nonce !== nonce) {
      port.close();

      return;
    }

    ipc.off(PAGE_PORT, connected);
    documentId = response.document;
    commands = port;
    port.onmessage = ({ data }: MessageEvent<PageBatch>) => {
      for (const command of data.commands) {
        try {
          receive(command);
        } catch (error) {
          // oxlint-disable-next-line no-restricted-globals -- this preload has no Effect logger.
          console.error("Page command failed", command.event._tag, error);
        }
      }

      if (data.batch !== undefined) send({ _tag: "PageBatchApplied", batch: data.batch });
    };

    for (const intent of pending.splice(0)) send(intent);
  };

  function reconnect(): void {
    commands?.close();
    documentId = undefined;
    nonce = crypto.getRandomValues(new Uint32Array(1))[0];
    ipc.off(PAGE_PORT, connected);
    ipc.on(PAGE_PORT, connected);
    ipc.send(PAGE_CONNECT, nonce);
  }

  let hints: PageHandler | undefined;

  const bridge = {
    document: () => documentId,
    install: (feature: PageFeature, initialize: (report: PageReporter) => PageHandler) => {
      const handler = initialize(send);

      if (feature === "menu") installMenu(handler);
      else hints = handler;
    },
  };

  // SAFETY: this global exists only in Electron's isolated preload world.
  (globalThis as typeof globalThis & { __kvistPage?: typeof bridge }).__kvistPage = bridge;

  reconnect();

  return { send, reconnect, hints: () => hints };
}
