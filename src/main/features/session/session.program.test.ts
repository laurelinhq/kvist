import { describe, expect, test } from "vite-plus/test";
import { type Cmd, type Model, type Msg, program } from "../../app/program";
import { readTab, savedHistory, type SessionState } from "../../session-state";
import { warn } from "../messages/messages.program";
import { Cmd as PromptsCmd, Msg as PromptsMsg } from "../prompts/prompts.program";
import { Msg as TabsMsg, sessionTabs } from "../tabs/tabs.program";
import { Cmd as SessionCmd, Msg as SessionMsg } from "./session.program";

const S = SessionMsg.cases;
const C = SessionCmd.cases;
const T = TabsMsg.cases;

const bounds = { width: 900, height: 700, x: 10, y: 20 };

const session = (urls: ReadonlyArray<string>, cleanExit: boolean): SessionState => ({
  tabs: urls.map(readTab),
  activeIndex: 0,
  width: 800,
  height: 600,
  x: null,
  y: null,
  cleanExit,
});

const crashed = session(["https://a/", "https://b/"], false);
const clean = session(["https://a/", "https://b/"], true);

const { SaveSession, MarkSessionClean } = SessionCmd.guards;
const isSave = (cmd: Cmd) => SaveSession(cmd) || MarkSessionClean(cmd);

/** Runs Msgs through the whole of main, answering the prompts Cmd as its interpreter does. */
function run(msgs: ReadonlyArray<Msg>, from: Model = program.init.model) {
  const pending = [...msgs];
  const cmds: Cmd[] = [];
  let model = from;

  for (let msg = pending.shift(); msg !== undefined; msg = pending.shift()) {
    const result = program.update(msg, model);

    model = result.model;
    pending.unshift(...result.msgs);

    for (const cmd of result.cmds) {
      if (PromptsCmd.guards.SessionRestoreDecided(cmd))
        pending.unshift(S.SessionRestoreAnswered.make({ allow: cmd.allow }));
      else cmds.push(cmd);
    }
  }

  return {
    model,
    saves: cmds.filter(isSave),
  };
}

const opened = (saved: SessionState | null) => run([S.SessionOpened.make({ saved })]).model;
const urls = ({ tabs }: Model) => tabs.order.map((id) => tabs.snapshots.get(id)!.url);
const asked = ({ prompts }: Model) => prompts.queue.map((entry) => entry.kind);
const answer = (allow: boolean) => PromptsMsg.cases.HeadAnswered.make({ allow });
const saveDue = S.SessionSaveDue.make({ bounds, at: 5 });

const visit = (url: string) =>
  T.TabOpenRequested.make({ url, after: undefined, background: false, origin: null, opener: null });

const closing = ({ tabs }: Model) =>
  S.SessionWindowClosing.make({
    state: { ...sessionTabs(tabs, () => null), ...bounds, cleanExit: true },
    at: 9,
  });

const closed = (model: Model) => run([closing(model)], model);

describe("launch", () => {
  test.each([
    ["no saved session", null],
    ["a clean exit", clean],
    ["a crash with only the homepage open", session(["kvist://newtab/"], false)],
    ["a window closed with no tabs", session([], true)],
  ])("after %s the homepage opens and nothing is asked", (_name, saved) => {
    const model = opened(saved);

    expect(urls(model)).toEqual(["kvist://newtab"]);
    expect(asked(model)).toEqual([]);
  });

  test("after a crash the homepage opens first, and the question waits over it", () => {
    const model = opened(crashed);

    expect(urls(model)).toEqual(["kvist://newtab"]);
    expect(asked(model)).toEqual(["session-restore"]);
  });
});

describe("the answer", () => {
  test("yes puts the saved tabs in place of the homepage", () => {
    const { model, saves } = run([answer(true)], opened(crashed));

    expect(urls(model)).toEqual(["https://a/", "https://b/"]);
    expect(model.session).toMatchObject({ phase: "open", last: null });
    expect(saves).toEqual([]);
  });

  test("yes keeps what the user opened meanwhile", () => {
    const { model } = run([visit("https://new/"), answer(true)], opened(crashed));

    expect(urls(model)).toEqual(["kvist://newtab", "https://new/", "https://a/", "https://b/"]);
  });

  test("no marks the row clean, and the command can still undo it", () => {
    const { model, saves } = run([answer(false)], opened(crashed));

    expect(saves).toEqual([C.MarkSessionClean.make({ bounds: null })]);
    expect(urls(model)).toEqual(["kvist://newtab"]);
    expect(urls(run([S.SessionRestoreRequested.make({})], model).model)).toEqual([
      "https://a/",
      "https://b/",
    ]);
  });

  test("until it comes, neither a save nor a close touches the crashed session", () => {
    const busy = run([visit("https://new/"), saveDue], opened(crashed));
    const end = closed(busy.model);

    expect([...busy.saves, ...end.saves]).toEqual([]);
    expect(asked(end.model)).toEqual([]);
    expect(run([saveDue], end.model).saves).toEqual([]);
  });

  test("tabs opened before the answer are saved after it", () => {
    const { saves } = run([visit("https://new/"), answer(false), saveDue], opened(crashed));

    expect(saves[1]).toMatchObject({ state: { tabs: [{}, { url: "https://new/" }] } });
  });
});

describe("the command", () => {
  const restore = S.SessionRestoreRequested.make({});

  test("brings back the last session after a clean exit, once", () => {
    const once = run([restore], opened(clean));

    expect(urls(once.model)).toEqual(["https://a/", "https://b/"]);
    const twice = run([restore], once.model);

    expect(urls(twice.model)).toEqual(["https://a/", "https://b/"]);
    expect(twice.model.messages.current).toEqual(
      run([warn("no session to restore")]).model.messages.current,
    );
  });

  test("answers the question while it is up", () => {
    const { model } = run([restore], opened(crashed));

    expect(urls(model)).toEqual(["https://a/", "https://b/"]);
    expect(asked(model)).toEqual([]);
  });
});

describe("saving", () => {
  test("a running save is unclean, and an untouched homepage is not worth one", () => {
    const model = opened(clean);

    expect(run([saveDue], model).saves).toEqual([]);
    expect(run([visit("https://new/"), saveDue], model).saves).toEqual([
      C.SaveSession.make({
        state: {
          tabs: ["kvist://newtab", "https://new/"].map(readTab),
          activeIndex: 1,
          ...bounds,
          cleanExit: false,
        },
        at: 5,
      }),
    ]);
  });

  test("closing with tabs saves them with their history as a clean exit", () => {
    const { model } = run([visit("https://new/")], opened(clean));

    const history = savedHistory("https://new/", {
      entries: [{ url: "https://new/", title: "New" }],
      index: 0,
    });

    const state = {
      ...sessionTabs(model.tabs, (_id, url) => (url === "https://new/" ? history : null)),
      ...bounds,
      cleanExit: true,
    };

    expect(run([S.SessionWindowClosing.make({ state, at: 9 })], model).saves).toEqual([
      C.SaveSession.make({ state, at: 9 }),
    ]);
  });

  test("opening and closing Kvist keeps the last session, with the new window bounds", () => {
    const model = opened(clean);
    const kept = [C.MarkSessionClean.make({ bounds })];
    const quit = run([T.TabCloseRequested.make({ id: 1 })], model).model;

    expect(closed(model).saves).toEqual(kept);
    expect(closed(quit).saves).toEqual(kept);
  });

  test("closing every tab leaves only the window bounds", () => {
    const { model } = run(
      [visit("https://new/"), saveDue, ...[1, 2].map((id) => T.TabCloseRequested.make({ id }))],
      opened(clean),
    );

    expect(closed(model).saves).toEqual([
      C.SaveSession.make({
        state: { tabs: [], activeIndex: 0, ...bounds, cleanExit: true },
        at: 9,
      }),
    ]);
  });

  test("typing on the homepage does not replace the last session", () => {
    const typed = T.TabActivityChanged.make({ id: 1, busy: true, edited: true });
    const { model, saves } = run([typed, saveDue], opened(clean));

    expect(saves).toEqual([]);
    expect(closed(model).saves).toEqual([C.MarkSessionClean.make({ bounds })]);

    const first = run([typed], opened(null)).model;

    expect(closed(first).saves).toMatchObject([{ state: { tabs: [{ url: "kvist://newtab" }] } }]);
  });

  test("a tab closed before its first save still clears the session", () => {
    const { model } = run(
      [visit("https://new/"), ...[1, 2].map((id) => T.TabCloseRequested.make({ id }))],
      opened(clean),
    );

    expect(closed(model).saves).toMatchObject([{ state: { tabs: [], ...bounds } }]);
  });

  test("a homepage that redirects does not replace the last session", () => {
    const model = opened(clean);
    const state = { ...model.tabs.snapshots.get(1)!, url: "https://home/en", loading: false };
    const landed = run([T.TabChanged.make({ id: 1, state }), saveDue], model);

    expect(landed.saves).toEqual([]);
    expect(closed(landed.model).saves).toEqual([C.MarkSessionClean.make({ bounds })]);
  });

  test("back on the homepage alone, a running save leaves nothing to ask about", () => {
    const { saves } = run(
      [visit("https://new/"), T.TabCloseRequested.make({ id: 2 }), saveDue],
      opened(clean),
    );

    expect(saves).toMatchObject([{ state: { tabs: [], cleanExit: false } }]);
  });

  test("a save that arrives after the close is dropped, and so is a second close", () => {
    const { model } = run([visit("https://new/")], opened(clean));
    const end = closed(model).model;

    expect(run([saveDue, closing(end)], end).saves).toEqual([]);
  });

  test("a window closed before its chrome loaded leaves the saved session alone", () => {
    expect(closed(program.init.model).saves).toEqual([]);
  });
});
