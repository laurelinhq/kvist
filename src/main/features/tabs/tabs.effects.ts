import { Clock, Effect } from "effect";
import type { Interpret } from "../../../shared/tea/store";
import { LegacyWindow } from "../../services/legacy-window";
import type { TabViews } from "../../tab-views";
import type { TabTimers } from "../../../shared/schema/config";
import { lowMemory } from "./lifecycle";
import { Cmd, Msg } from "./tabs.program";

export function monitor(
  timers: TabTimers,
  dispatch: (msg: Msg) => void,
  pressure = () => lowMemory(process.getSystemMemoryInfo(), process.platform),
) {
  if (timers.freezeAfter === null && timers.unloadAfter === null && !timers.pressure)
    return Effect.void;
  const interval = Math.min(15_000, timers.freezeAfter ?? Infinity, timers.unloadAfter ?? Infinity);

  return Effect.gen(function* () {
    let sampleAt = (yield* Clock.currentTimeMillis) + 15_000;

    while (true) {
      const now = yield* Clock.currentTimeMillis;
      yield* Effect.sleep(
        timers.pressure ? Math.min(interval, Math.max(1, sampleAt - now)) : interval,
      );
      const at = yield* Clock.currentTimeMillis;
      const sample = timers.pressure && at >= sampleAt;

      if (sample) sampleAt = at + 15_000;
      dispatch(Msg.cases.TabTimersChecked.make({ at, pressure: sample && pressure() }));
    }
  });
}

const onViews = (act: (views: TabViews) => void) =>
  Effect.map(Effect.service(LegacyWindow), (window) => {
    if (window.current !== undefined) act(window.current.tabs);
  });

export const interpret: Interpret<Msg, Cmd, never, LegacyWindow> = (cmd, dispatch) =>
  Cmd.match(cmd, {
    CreateTabView: (view) => onViews((views) => views.create(view)),
    StampBackground: ({ id }) =>
      Effect.map(Clock.currentTimeMillis, (at) =>
        dispatch(Msg.cases.TabBackgrounded.make({ id, at })),
      ),
    SetFrozen: ({ id, frozen }) => onViews((views) => views.setFrozen(id, frozen)),
    CaptureTab: ({ candidates }) =>
      Effect.flatMap(Effect.service(LegacyWindow), (window) =>
        Effect.asVoid(window.current?.tabs.prepareSleep(candidates) ?? Effect.void),
      ),
    CaptureTimedTabs: ({ idle, pressure }) =>
      Effect.flatMap(
        Effect.service(LegacyWindow),
        (window) => window.current?.tabs.prepareTimedSleep(idle, pressure) ?? Effect.void,
      ),
    DestroyTabView: ({ id }) => onViews((views) => views.destroy(id)),
    FocusTab: ({ id }) => onViews((views) => views.focus(id)),
    SyncTabZoom: ({ id }) => onViews((views) => views.syncZoom(id)),
    HideTabContextMenu: ({ id }) => onViews((views) => views.hideContextMenu(id)),
    CancelTabFullscreen: ({ id }) => onViews((views) => views.cancelFullscreen(id)),
    SetWindowFullscreen: ({ fullscreen }) =>
      onViews((views) => views.setWindowFullscreen(fullscreen)),
    CloseWindow: () => onViews((views) => views.closeWindow()),
    RequestExternal: ({ url, scheme, origin, selfInitiated, opener }) =>
      onViews((views) => views.requestExternal(url, scheme, origin, selfInitiated, opener)),
  });
