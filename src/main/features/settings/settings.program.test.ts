import { describe, expect, test } from "vite-plus/test";
import { DEFAULT_CONFIG, DEFAULT_SETTINGS } from "../../../shared/config";
import { Msg as ConfigMsg } from "../config/config.program";
import { say, warn } from "../messages/messages.program";
import { init, Msg, update } from "./settings.program";

const draft = {
  setup: {
    recipe: "tui",
    colorscheme: undefined,
    appearance: undefined,
    inputMode: "vim" as const,
    omnibox: "top" as const,
    tabs: "top" as const,
    density: "normal" as const,
    searchUrl: DEFAULT_SETTINGS.searchUrl,
  },
  layout: {
    tabs: { ...DEFAULT_SETTINGS.layout.tabs, size: null },
    omnibox: { ...DEFAULT_SETTINGS.layout.omnibox, size: null },
    bookmarks: { ...DEFAULT_SETTINGS.layout.bookmarks, size: null },
    downloads: { ...DEFAULT_SETTINGS.layout.downloads, size: null },
    status: { ...DEFAULT_SETTINGS.layout.status, size: null },
    find: { ...DEFAULT_SETTINGS.layout.find, size: null },
    completion: { ...DEFAULT_SETTINGS.layout.completion, size: null },
  },
  tokenOverrides: [],
};

describe("settings preview", () => {
  test("only the newest revision becomes the config preview", () => {
    const first = update(
      Msg.cases.SettingsPreviewLoaded.make({
        generation: 0,
        revision: 2,
        draft,
        config: DEFAULT_CONFIG,
      }),
      init,
    );

    const stale = update(
      Msg.cases.SettingsPreviewLoaded.make({
        generation: 0,
        revision: 1,
        draft,
        config: DEFAULT_CONFIG,
      }),
      first.model,
    );

    expect(first.msgs).toEqual([
      ConfigMsg.cases.PreviewLoaded.make({
        owner: "settings",
        revision: 2,
        config: DEFAULT_CONFIG,
      }),
    ]);
    expect(stale.model).toEqual(first.model);
    expect(stale.msgs).toEqual([]);
  });

  test("save keeps the preview for the watcher, while revert restores now", () => {
    const shown = update(
      Msg.cases.SettingsPreviewLoaded.make({
        generation: 0,
        revision: 1,
        draft,
        config: DEFAULT_CONFIG,
      }),
      init,
    ).model;

    expect(
      update(Msg.cases.SettingsSaved.make({ generation: 0, revision: 1 }), shown).msgs,
    ).toEqual([
      ConfigMsg.cases.PreviewEnded.make({ owner: "settings", saved: true }),
      say("Settings saved"),
    ]);
    expect(update(Msg.cases.SettingsReverted.make({ revision: 3 }), shown).msgs).toEqual([
      ConfigMsg.cases.PreviewEnded.make({ owner: "settings", saved: false }),
    ]);
  });

  test("a departed Settings page still reports both save outcomes without ending the new preview", () => {
    const left = update(Msg.cases.SettingsPageLeft.make({}), init).model;

    const reopened = update(
      Msg.cases.SettingsPreviewLoaded.make({
        generation: 1,
        revision: 2,
        draft,
        config: DEFAULT_CONFIG,
      }),
      left,
    ).model;

    const saved = update(Msg.cases.SettingsSaved.make({ generation: 0, revision: 2 }), reopened);
    const failed = update(Msg.cases.SettingsSaveFailed.make({}), reopened);

    expect(saved).toEqual({ model: reopened, cmds: [], msgs: [say("Settings saved")] });
    expect(failed).toEqual({ model: reopened, cmds: [], msgs: [warn("Settings not saved")] });
  });

  test("leaving Settings revokes even higher revisions from its old document", () => {
    const preview = (generation: number, revision: number) =>
      Msg.cases.SettingsPreviewLoaded.make({ generation, revision, draft, config: DEFAULT_CONFIG });

    const shown = update(preview(0, 1), init).model;
    const ended = update(Msg.cases.SettingsPageLeft.make({}), shown);

    expect(ended.model).toEqual({ generation: 1, revision: 1, draft: null });
    expect(ended.msgs).toEqual([
      ConfigMsg.cases.PreviewEnded.make({ owner: "settings", saved: false }),
    ]);
    expect(update(preview(0, 5), ended.model).msgs).toEqual([]);
    const reopened = update(preview(1, 2), ended.model);

    expect(reopened.model.revision).toBe(2);
    expect(reopened.msgs).toHaveLength(1);
    expect(update(preview(0, 6), reopened.model).model).toBe(reopened.model);
  });
});
