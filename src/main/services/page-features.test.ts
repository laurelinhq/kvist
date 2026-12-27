import { expect, test, vi } from "vite-plus/test";
import { PageEvent, PageIntent } from "../../shared/rpc/page";
import { PageFeatures } from "./page-features";

const E = PageEvent.cases;
const I = PageIntent.cases;
const show = E.HintsShown.make({});
const key = E.HintKeyPressed.make({ key: "a" });
const hide = E.HintsHidden.make({});

function setup() {
  const post = vi.fn();
  const report = vi.fn();
  const install = vi.fn<() => Promise<boolean>>();

  return { post, report, install, features: new PageFeatures(post, report, install) };
}

const settle = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

test("first use installs once and queues keys for the latest show only", async () => {
  const { features, post, install } = setup();
  const loading = Promise.withResolvers<boolean>();

  install.mockReturnValue(loading.promise);
  features.send(hide);
  features.send(key);
  expect(install).not.toHaveBeenCalled();
  features.send(show);
  features.send(key);
  features.send(hide);
  features.send(show);
  features.send(key);
  features.send(key);
  expect(install).toHaveBeenCalledExactlyOnceWith("hints");
  expect(post).not.toHaveBeenCalled();

  loading.resolve(true);
  await settle();
  expect(post.mock.calls.flat()).toEqual([
    { event: show, session: 2 },
    { event: key, session: 2 },
    { event: key, session: 2 },
  ]);
  expect(features.accepts(I.HintsEnded.make({ session: 1 }))).toBe(false);
  const clicked = I.HintClicked.make({ point: { x: 1, y: 1 }, session: 2 });

  expect(features.accepts(clicked)).toBe(true);
  expect(features.accepts(clicked)).toBe(false);
});

test("failure unwinds the matching hint session and permits retry", async () => {
  const { features, post, report, install } = setup();

  install.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  features.send(show);
  await settle();
  expect(report).toHaveBeenCalledExactlyOnceWith(I.HintsEnded.make({ session: 1 }));
  features.send(show);
  await settle();
  expect(post).toHaveBeenCalledExactlyOnceWith({ event: show, session: 2 });
});

const menu = E.ContextMenuChanged.make({
  menu: {
    x: 0,
    y: 0,
    css: "",
    items: [
      { type: "item", id: "off", label: "Off", enabled: false },
      { type: "item", id: "on", label: "On", enabled: true },
    ],
  },
});

test("only the latest menu and its enabled item can complete", async () => {
  const { features, post, install } = setup();

  install.mockResolvedValue(true);
  features.send(menu);
  features.send(menu);
  await settle();
  expect(post).toHaveBeenCalledExactlyOnceWith({ event: menu, session: 2 });
  expect(features.accepts(I.ContextMenuPicked.make({ id: "on", session: 1 }))).toBe(false);
  expect(features.accepts(I.ContextMenuPicked.make({ id: "off", session: 2 }))).toBe(false);
  expect(features.accepts(I.ContextMenuPicked.make({ id: "on", session: 2 }))).toBe(true);
  expect(features.accepts(I.ContextMenuPicked.make({ id: "on", session: 2 }))).toBe(false);
});

test("closing the document cancels a menu that is still installing", async () => {
  const { features, post, report, install } = setup();
  const loading = Promise.withResolvers<boolean>();

  install.mockReturnValue(loading.promise);
  features.send(menu);
  features.close();
  loading.resolve(true);
  await settle();
  expect(post).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledExactlyOnceWith(
    I.ContextMenuPicked.make({ id: null, session: 1 }),
  );
});
