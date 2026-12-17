import type { Session } from "electron";
import { Context, Effect, Layer, Stream } from "effect";
import { httpOrigin } from "../../shared/url";
import { MainStore } from "../app/store";
import { checkPermission, Msg, rulePermission } from "../features/prompts/prompts.program";
import { TabActivity } from "./tab-activity";
import { Requesters } from "./requesters";
import type { PageContents } from "../page-host";

/**
 * Where questions enter the loop: Chromium's permission handlers, and a tab
 * asking to hand a URL to the desktop. The handlers answer on the spot when
 * the model already knows; otherwise they leave a requester waiting.
 */
export class PromptsGate extends Context.Service<
  PromptsGate,
  {
    /** Installs the request and check handlers; the session allows one pair, for the app's life. */
    readonly attach: (session: Session) => void;
    readonly requestExternal: (
      url: string,
      scheme: string,
      origin: string | null,
      selfInitiated: boolean,
      contents: PageContents | null,
    ) => void;
  }
>()("kvist/PromptsGate") {
  static layer = Layer.effect(
    PromptsGate,
    Effect.gen(function* () {
      const store = yield* MainStore;
      const activity = yield* TabActivity;
      const requesters = yield* Requesters;

      yield* requesters.gone.pipe(
        Stream.runForEach((requester) =>
          Effect.sync(() => store.dispatch(Msg.cases.RequesterGone.make({ requester }))),
        ),
        Effect.forkScoped,
      );

      return {
        attach: (session) => {
          session.setPermissionRequestHandler((contents, permission, callback, details) => {
            const origin = httpOrigin(details.requestingUrl);
            const mediaTypes = "mediaTypes" in details ? details.mediaTypes : undefined;
            const ruling = rulePermission(store.get().prompts, permission, origin, mediaTypes);

            const settled = activity.current(contents)?.permission(permission === "media");

            const answer = (allow: boolean) => {
              settled?.(allow);
              callback(allow);
            };

            if (ruling.kind !== "ask" || origin === null) return answer(ruling.kind === "grant");
            const requester = requesters.register(contents, answer);

            store.dispatch(
              Msg.cases.PermissionRequested.make({
                requester,
                origin,
                permission: ruling.permission,
                mediaTypes: ruling.mediaTypes,
              }),
            );
          });
          session.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) =>
            checkPermission(
              store.get().prompts,
              permission,
              httpOrigin(requestingOrigin),
              details.mediaType,
            ),
          );
        },
        requestExternal: (url, scheme, origin, selfInitiated, contents) => {
          const requester =
            contents === null
              ? 0
              : requesters.register(contents, activity.current(contents)?.permission(false));

          store.dispatch(
            Msg.cases.ExternalProtocolRequested.make({
              requester,
              url,
              scheme,
              origin,
              selfInitiated,
              watched: contents !== null,
            }),
          );
        },
      };
    }),
  );
}
