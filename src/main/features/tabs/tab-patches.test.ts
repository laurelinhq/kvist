import { expect, test } from "vite-plus/test";
import * as Chrome from "../../../renderer/features/main/main.program";
import { readTab, savedHistory } from "../../session-state";
import { init, Msg, strip, tabPatches, update } from "./tabs.program";

test("applying each batch produces the same strip as subscribing again", () => {
  const M = Msg.cases;
  let main = init;
  let chrome = Chrome.init;

  function dispatch(msg: Msg) {
    const before = main;
    main = update(msg, main).model;
    const patches = tabPatches(before, main);

    if (patches.length > 0)
      chrome = Chrome.update(Chrome.Msg.cases.TabsPatched.make({ patches }), chrome).model;
    expect(chrome.browser).toStrictEqual(strip(main));
  }

  const url = "https://a.example/";
  const history = savedHistory(url, { entries: [{ url, title: "page" }], index: 0 });
  dispatch(
    M.SessionTabsRestored.make({
      tabs: [readTab(url), readTab("https://b.example/"), readTab("https://c.example/")],
      activeIndex: 0,
      lazy: true,
    }),
  );
  const state = { ...main.snapshots.get(1)!, loading: false, favicon: "icon", bookmarked: true };
  dispatch(M.TabChanged.make({ id: 1, state }));
  dispatch(M.TabActivated.make({ id: 2 }));
  dispatch(M.TabBackgrounded.make({ id: 1, at: 0 }));
  dispatch(M.TabSleepPrepared.make({ attempt: { id: 1, period: 1, policy: null }, history }));
  expect(chrome.browser.tabs[0]?.dormant).toBe(true);
  dispatch(M.TabActivated.make({ id: 1 }));
  dispatch(
    M.TabChanged.make({
      id: 1,
      state: { ...state, url: "https://new.example/", favicon: null, bookmarked: false },
    }),
  );
  dispatch(M.TabCloseRequested.make({ id: 2 }));
  dispatch(M.TabReopenRequested.make({}));
  dispatch(
    M.TabOpenRequested.make({ url, after: 1, background: true, origin: null, opener: null }),
  );
  dispatch(M.TabDied.make({ id: 2 }));
  dispatch(M.TabWindowClosed.make({}));
});
