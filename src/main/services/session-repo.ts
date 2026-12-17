import { Context, Effect, Layer, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { parse } from "../db/validation";

import { readTab, storeTab, StoredTabs, SessionTab, type SessionState } from "../session-state";

export type { SessionState } from "../session-state";

const Int = Schema.Int;
const NonNegative = Int.check(Schema.isGreaterThanOrEqualTo(0));
const Positive = Int.check(Schema.isGreaterThan(0));

const activeWithinTabs = Schema.makeFilter(
  (state: { readonly tabs: ReadonlyArray<SessionTab>; readonly activeIndex: number }) =>
    state.activeIndex < state.tabs.length || "activeIndex within tabs.length",
);

const SaveInput = Schema.Struct({
  tabs: Schema.NonEmptyArray(SessionTab),
  activeIndex: NonNegative,
  width: Positive,
  height: Positive,
  x: Schema.NullOr(Int),
  y: Schema.NullOr(Int),
  savedAt: NonNegative,
}).check(activeWithinTabs);

const decodeDetails = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      savedAt: NonNegative,
      tabs: StoredTabs,
    }),
  ),
);

const StoredSession = Schema.Struct({
  tabsJson: Schema.fromJsonString(StoredTabs),
  tabDetailsJson: Schema.NullOr(Schema.String),
  savedAt: NonNegative,
  activeIndex: NonNegative,
  width: Positive,
  height: Positive,
  x: Schema.NullOr(Int),
  y: Schema.NullOr(Int),
});

export class SessionRepo extends Context.Service<
  SessionRepo,
  {
    /** One saved session, overwritten on every save. Invalid input is dropped, not thrown. */
    readonly save: (state: SessionState, savedAt: number) => Effect.Effect<boolean>;
    readonly clear: Effect.Effect<void>;
    /** The saved session, or null when there is none or it no longer decodes. */
    readonly load: Effect.Effect<SessionState | null>;
  }
>()("kvist/SessionRepo") {
  static layer = Layer.effect(
    SessionRepo,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      const rows = SqlSchema.findAll({
        Request: Schema.Void,
        Result: Schema.Unknown,
        execute: () => sql`
          SELECT tabs_json, tab_details_json, saved_at, active_index, width, height, x, y
          FROM session WHERE id = 1
        `,
      });

      return {
        save: (state, savedAt) => {
          const validated = parse(SaveInput, { ...state, savedAt });

          if (validated.problem !== undefined) return Effect.succeed(false);
          const { tabs, ...rest } = validated.value;

          const row = {
            id: 1,
            tabsJson: JSON.stringify(tabs.map((tab) => tab.url)),
            tabDetailsJson: JSON.stringify({ savedAt, tabs: tabs.map(storeTab) }),
            ...rest,
          };

          return sql`
            INSERT INTO session ${sql.insert(row)}
            ON CONFLICT (id) DO UPDATE SET
              tabs_json = excluded.tabs_json, tab_details_json = excluded.tab_details_json,
              active_index = excluded.active_index,
              width = excluded.width, height = excluded.height, x = excluded.x, y = excluded.y,
              saved_at = excluded.saved_at
          `.pipe(
            Effect.as(true),
            Effect.catchCause((cause) =>
              Effect.as(Effect.logError("could not save the session", cause), false),
            ),
          );
        },
        clear: sql`DELETE FROM session WHERE id = 1`.pipe(
          Effect.asVoid,
          Effect.catchCause((cause) => Effect.logError("could not clear the saved session", cause)),
        ),
        load: rows(undefined).pipe(
          Effect.map((found) => {
            const stored = parse(StoredSession, found[0]);

            if (stored.problem !== undefined) return null;
            const { tabsJson, tabDetailsJson, savedAt, ...rest } = stored.value;

            if (rest.activeIndex >= tabsJson.length) return null;

            const details = decodeDetails(tabDetailsJson);
            const tabs = tabsJson.map(readTab);

            // A downgrade may have rewritten the URLs without touching the extra column.
            if (
              Option.isSome(details) &&
              details.value.savedAt === savedAt &&
              details.value.tabs.length === tabs.length
            ) {
              const richer = details.value.tabs.map(readTab);

              if (richer.every((tab, i) => tab.url === tabs[i]?.url))
                return { tabs: richer, ...rest };
            }

            return { tabs, ...rest };
          }),
          Effect.catchCause((cause) =>
            Effect.as(Effect.logError("could not read the saved session", cause), null),
          ),
        ),
      };
    }),
  );
}
