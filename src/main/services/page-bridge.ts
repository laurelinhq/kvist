import type {
  IpcMainEvent,
  MessageChannelMain,
  MessagePortMain,
  WebContents,
  WebFrameMain,
} from "electron";
import { Effect, Result, Schema } from "effect";
import { PAGE_CONNECT, PAGE_PORT, PAGE_REPORT } from "../../shared/page-channel";
import { PageConnect, PageEvent, PageIntent, PageReport } from "../../shared/rpc/page";
import { countMessage } from "../agent/perf";
import { pageLink } from "../links";
import { PageCommands } from "./page-commands";
import { installPageFeature, PageFeatures } from "./page-features";

interface DocumentLink {
  readonly id: number;
  readonly nonce: number;
  readonly frame: WebFrameMain;
  readonly port: MessagePortMain;
  readonly features: PageFeatures;
  readonly commands: PageCommands;
}

const connectPayload = Schema.decodeUnknownResult(PageConnect);
const reportPayload = Schema.decodeUnknownResult(PageReport);

interface PageInspection {
  readonly dispatch: (event: PageEvent) => boolean;
  readonly busy: () => ReadonlyArray<string>;
}

const inspections = new WeakMap<WebContents, PageInspection>();

export const pageInspection = (contents: WebContents): PageInspection | undefined =>
  inspections.get(contents);

export const watchPage = (
  contents: WebContents,
  channel: () => MessageChannelMain,
  receive: (intent: PageIntent) => void,
) => {
  const ipc = contents.ipc;
  let document: DocumentLink | undefined;
  let nextDocument = 0;

  function publish(event: PageEvent): boolean {
    if (document === undefined) {
      if (PageEvent.guards.HintsShown(event))
        receive(PageIntent.cases.HintsEnded.make({ session: 0 }));

      if (PageEvent.guards.ContextMenuChanged(event) && event.menu !== null)
        receive(PageIntent.cases.ContextMenuPicked.make({ id: null, session: 0 }));

      return false;
    }

    document.features.send(event);

    return true;
  }

  const page = pageLink(publish);

  const disconnect = (): void => {
    const previous = document;

    document = undefined;
    previous?.commands.close();
    previous?.port.close();
    page.disconnect();
    previous?.features.close();
  };

  const mainFrame = (event: IpcMainEvent): WebFrameMain | null => {
    if (contents.isDestroyed() || event.sender !== contents) return null;
    const frame = event.senderFrame;

    return frame === contents.mainFrame ? frame : null;
  };

  const connect = (event: IpcMainEvent, payload: unknown): void => {
    const frame = mainFrame(event);
    const decoded = connectPayload(payload);

    if (frame === null || Result.isFailure(decoded)) return;
    const nonce = decoded.success;

    if (document?.frame === frame && document.nonce === nonce) return;
    disconnect();
    const { port1, port2 } = channel();
    const id = ++nextDocument;

    const commands = new PageCommands((batch) => {
      countMessage("page", "out", batch);
      port1.postMessage(batch);
    });

    const features = new PageFeatures(
      (command) => commands.send(command),
      receive,
      (feature) => installPageFeature(contents, id, feature, () => document?.id === id),
    );

    const link = { id, nonce, frame, port: port1, features, commands };

    document = link;
    port1.once("close", () => {
      if (document === link) disconnect();
    });
    frame.postMessage(PAGE_PORT, { nonce, document: link.id }, [port2]);
  };

  const report = (event: IpcMainEvent, payload: unknown): void => {
    const current = document;

    if (current === undefined || mainFrame(event) !== current.frame) return;
    const decoded = reportPayload(payload);

    if (Result.isFailure(decoded) || decoded.success.document !== current.id) return;
    const intent = decoded.success.intent;

    countMessage("page", "in", decoded.success);

    if (PageIntent.guards.PageBatchApplied(intent)) current.commands.applied(intent.batch);
    else if (PageIntent.guards.TabUnloadChecked(intent))
      page.checkedEdits(intent.request, intent.clean);
    else if (current.features.accepts(intent)) receive(intent);
  };

  return Effect.acquireRelease(
    Effect.sync(() => {
      inspections.set(contents, {
        dispatch: publish,
        busy: () =>
          document === undefined ? [] : [...document.commands.busy, ...document.features.busy],
      });
      ipc.on(PAGE_CONNECT, connect);
      ipc.on(PAGE_REPORT, report);
      contents.on("did-navigate", disconnect);
      contents.on("render-process-gone", disconnect);

      return page.send;
    }),
    () =>
      Effect.sync(() => {
        inspections.delete(contents);
        ipc.off(PAGE_CONNECT, connect);
        ipc.off(PAGE_REPORT, report);
        contents.off("did-navigate", disconnect);
        contents.off("render-process-gone", disconnect);
        disconnect();
      }),
  );
};
