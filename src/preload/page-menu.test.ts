import { expect, test, vi } from "vite-plus/test";
import { PageEvent, PageIntent } from "../shared/rpc/page";
import { pageMenu } from "./page-menu";

const menu = PageEvent.cases.ContextMenuChanged.make({
  menu: { x: 10, y: 10, items: [], css: "" },
});

test.each(["mousedown", "scroll", "resize"])("%s dismisses a menu before it can render", (name) => {
  const target = new EventTarget();
  const report = vi.fn();
  const render = vi.fn();
  const page = pageMenu(target, report);

  page.receive({ event: menu, session: 1 });
  target.dispatchEvent(new Event(name));
  page.install(render);
  target.dispatchEvent(new Event(name));
  expect(render).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledExactlyOnceWith(
    PageIntent.cases.ContextMenuPicked.make({ id: null, session: 1 }),
  );
});

test("install renders only the latest request and stops watching for dismissal", () => {
  const target = new EventTarget();
  const report = vi.fn();
  const render = vi.fn();
  const page = pageMenu(target, report);

  page.receive({ event: menu, session: 1 });
  page.receive({ event: menu, session: 2 });
  page.install(render);
  target.dispatchEvent(new Event("scroll"));
  expect(render).toHaveBeenCalledExactlyOnceWith({ event: menu, session: 2 });
  expect(report).not.toHaveBeenCalled();
});

test("a hide command clears a menu before installation finishes", () => {
  const target = new EventTarget();
  const report = vi.fn();
  const render = vi.fn();
  const page = pageMenu(target, report);

  page.receive({ event: menu, session: 1 });
  page.receive({ event: PageEvent.cases.ContextMenuChanged.make({ menu: null }) });
  target.dispatchEvent(new Event("scroll"));
  page.install(render);
  expect(render).not.toHaveBeenCalled();
  expect(report).not.toHaveBeenCalled();
});
