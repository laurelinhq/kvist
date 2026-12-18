import { Schema } from "effect";
import { UserConfig } from "../../../shared/schema/config";
import { SettingsDraft } from "../../../shared/schema/settings-page";
import { next, type Next } from "../../../shared/tea/program";
import { type Msg as ConfigMsg, Msg as ConfigMsgs } from "../config/config.program";
import { type Msg as MessagesMsg, say, warn } from "../messages/messages.program";

export interface Model {
  readonly generation: number;
  readonly revision: number;
  readonly draft: SettingsDraft | null;
}

export const init: Model = { generation: 0, revision: 0, draft: null };

export const Msg = Schema.TaggedUnion({
  SettingsPreviewLoaded: {
    generation: Schema.Int,
    revision: Schema.Int,
    draft: SettingsDraft,
    config: UserConfig,
  },
  SettingsSaved: { generation: Schema.Int, revision: Schema.Int },
  SettingsSaveFailed: {},
  SettingsReverted: { revision: Schema.Int },
  SettingsPageLeft: {},
});

export type Msg = typeof Msg.Type;

type Result = Next<Model, ConfigMsg | MessagesMsg, never>;

const owner = "settings";

export function update(msg: Msg, model: Model): Result {
  return Msg.match(msg, {
    SettingsPreviewLoaded: ({ generation, revision, draft, config }) => {
      if (generation !== model.generation || revision <= model.revision) return next(model);

      return next(
        { ...model, revision, draft },
        [],
        [ConfigMsgs.cases.PreviewLoaded.make({ owner, revision, config })],
      );
    },
    SettingsSaved: ({ generation, revision }) => {
      const saved = say("Settings saved");

      if (generation !== model.generation || revision !== model.revision)
        return next(model, [], [saved]);

      return next(
        { ...model, draft: null },
        [],
        [ConfigMsgs.cases.PreviewEnded.make({ owner, saved: true }), saved],
      );
    },
    SettingsSaveFailed: () => next(model, [], [warn("Settings not saved")]),
    SettingsReverted: ({ revision }) =>
      next(
        { ...model, revision: Math.max(model.revision, revision), draft: null },
        [],
        [ConfigMsgs.cases.PreviewEnded.make({ owner, saved: false })],
      ),
    SettingsPageLeft: () =>
      next(
        { ...model, generation: model.generation + 1, draft: null },
        [],
        [ConfigMsgs.cases.PreviewEnded.make({ owner, saved: false })],
      ),
  });
}
