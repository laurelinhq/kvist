import { expect, test, vi } from "vite-plus/test";
import { PageEvent } from "../../shared/rpc/page";
import { PageCommands } from "./page-commands";

const scroll = { event: PageEvent.cases.ScrollRequested.make({ command: "down" }) };
const blur = { event: PageEvent.cases.BlurRequested.make({}) };

function setup() {
  const post = vi.fn();
  const scheduled = new Map<number, () => void>();

  const commands = new PageCommands(post, (delay, run) => {
    scheduled.set(delay, run);

    return () => void scheduled.delete(delay);
  });

  const wake = (delay: number) => {
    const run = scheduled.get(delay);

    scheduled.delete(delay);
    expect(run).toBeDefined();
    run?.();
  };

  return { post, commands, scheduled, wake };
}

test("first scroll goes promptly; followers batch in order after the matching reply", () => {
  const { commands, post, wake } = setup();

  commands.send(scroll);
  expect(post).toHaveBeenCalledExactlyOnceWith({ commands: [scroll], batch: 1 });
  commands.send(blur);
  commands.send(scroll);
  commands.applied(2);
  expect(post).toHaveBeenCalledTimes(1);
  commands.applied(1);
  commands.send(scroll);
  wake(4);
  expect(post).toHaveBeenLastCalledWith({ commands: [blur, scroll, scroll], batch: 2 });
  commands.applied(2);
  expect(commands.busy).toEqual([]);
});

test("an unload check does not wait for a scroll acknowledgment", () => {
  const { commands, post, wake } = setup();
  const check = { event: PageEvent.cases.TabUnloadCheckRequested.make({ request: 17 }) };

  commands.send(scroll);
  commands.send(scroll);
  commands.send(check);
  expect(post.mock.calls.flat()).toEqual([{ commands: [scroll], batch: 1 }, { commands: [check] }]);
  wake(1000);
  expect(post).toHaveBeenLastCalledWith({ commands: [scroll], batch: 2 });
});

test("a menu reaches the preload while a scroll batch is in flight", () => {
  const { commands, post } = setup();
  const hide = { event: PageEvent.cases.ContextMenuChanged.make({ menu: null }) };

  commands.send(scroll);
  commands.send(hide);
  expect(post).toHaveBeenLastCalledWith({ commands: [hide] });
});

test("a missing reply stops blocking, while a closed connection drops queued work", () => {
  const { commands, post, scheduled, wake } = setup();

  commands.send(scroll);
  commands.send(blur);
  wake(1000);
  expect(post).toHaveBeenLastCalledWith({ commands: [blur] });
  commands.send(scroll);
  commands.send(blur);
  commands.close();
  expect(scheduled.size).toBe(0);
  expect(commands.busy).toEqual([]);
  expect(post).toHaveBeenCalledTimes(3);
});
