import { ipcRenderer } from "electron";
import type {
  PageBatch,
  PageFeature,
  PageHandler,
  PageIntent,
  PageReceiver,
  PageReporter,
} from "../shared/rpc/page";

import { PAGE_CONNECT, PAGE_PORT, PAGE_REPORT } from "../shared/page-channel";

export function connectPage(receive: PageReceiver) {
  const pending: PageIntent[] = [];
  let nonce: number | undefined;
  let documentId: number | undefined;
  let commands: MessagePort | undefined;

  const send = (intent: PageIntent): void => {
    if (documentId === undefined) pending.push(intent);
    else ipcRenderer.send(PAGE_REPORT, { document: documentId, intent });
  };

  const connected = (
    event: Electron.IpcRendererEvent,
    response: { nonce: number; document: number },
  ) => {
    const [port] = event.ports;

    if (port === undefined) return;

    if (response.nonce !== nonce) {
      port.close();

      return;
    }

    ipcRenderer.off(PAGE_PORT, connected);
    documentId = response.document;
    commands = port;
    port.onmessage = ({ data }: MessageEvent<PageBatch>) => {
      for (const command of data.commands) receive(command);

      if (data.batch !== undefined) send({ _tag: "PageBatchApplied", batch: data.batch });
    };

    for (const intent of pending.splice(0)) send(intent);
  };

  function reconnect(): void {
    commands?.close();
    documentId = undefined;
    nonce = crypto.getRandomValues(new Uint32Array(1))[0];
    ipcRenderer.off(PAGE_PORT, connected);
    ipcRenderer.on(PAGE_PORT, connected);
    ipcRenderer.send(PAGE_CONNECT, nonce);
  }

  const installed: Partial<Record<PageFeature, PageHandler>> = {};

  const bridge = {
    document: () => documentId,
    install: (feature: PageFeature, initialize: (report: PageReporter) => PageHandler) => {
      installed[feature] = initialize(send);
    },
  };

  // SAFETY: this global exists only in Electron's isolated preload world.
  (globalThis as typeof globalThis & { __kvistPage?: typeof bridge }).__kvistPage = bridge;

  reconnect();

  return { send, reconnect, installed };
}
