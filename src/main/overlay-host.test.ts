import { expect, test, vi } from "vite-plus/test";
import { HIDDEN, OverlaySlot } from "./overlay-host";

function setup() {
  let seq = 0;
  const request = vi.fn(() => ++seq);
  const slot = new OverlaySlot(request);
  const host = { setBounds: vi.fn(), setVisible: vi.fn(), webContents: { focus: vi.fn() } };
  const show = { bounds: { x: 1, y: 2, width: 3, height: 4 }, focus: 1, publish: vi.fn() };

  return { request, slot, host, show };
}

test("late readiness uses the latest bounds and never presents a cancelled opening", () => {
  const { request, slot, host, show } = setup();
  slot.render(null);
  expect(request).not.toHaveBeenCalled();
  slot.render(show);
  slot.render(null);
  slot.ready(1, host);
  expect(host.setBounds).toHaveBeenCalledWith(HIDDEN);
  expect(host.setVisible).toHaveBeenCalledWith(false);
  expect(show.publish).not.toHaveBeenCalled();
  slot.render(show);
  expect(request).toHaveBeenCalledOnce();
  expect(host.setBounds).toHaveBeenLastCalledWith(show.bounds);
  expect(host.setVisible).toHaveBeenCalledBefore(show.publish);
  expect(show.publish).toHaveBeenCalledBefore(host.webContents.focus);
  slot.render({ ...show, bounds: { ...show.bounds, height: 20 } });
  expect(host.webContents.focus).toHaveBeenCalledOnce();
  slot.render({ ...show, focus: 2 });
  expect(host.webContents.focus).toHaveBeenCalledTimes(2);
});

test("an opening waits for a usable content rect before publishing or taking focus", () => {
  const { slot, host, show } = setup();
  slot.render({ ...show, bounds: HIDDEN });
  slot.ready(1, host);
  expect(host.setVisible).toHaveBeenLastCalledWith(false);
  expect(show.publish).not.toHaveBeenCalled();
  expect(host.webContents.focus).not.toHaveBeenCalled();

  slot.render(show);
  expect(host.setVisible).toHaveBeenLastCalledWith(true);
  expect(show.publish).toHaveBeenCalledOnce();
  expect(host.webContents.focus).toHaveBeenCalledOnce();
});

test("a stale load or close cannot replace the next child", () => {
  const { slot, host, show } = setup();
  slot.render(show);
  slot.retire(1);
  slot.render(show);
  slot.ready(1, host);
  slot.retire(1);
  expect(show.publish).not.toHaveBeenCalled();
  slot.ready(2, host);
  expect(show.publish).toHaveBeenCalledOnce();
});
