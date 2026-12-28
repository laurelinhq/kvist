import type { PageCommand, PageReceiver, PageReporter } from "../shared/rpc/page";

export function pageMenu(target: EventTarget, report: PageReporter) {
  let pending: { readonly command: PageCommand; readonly watch: AbortController } | undefined;
  let render: PageReceiver | undefined;

  function clear(): void {
    pending?.watch.abort();
    pending = undefined;
  }

  return {
    receive(command: PageCommand): void {
      if (render !== undefined) return render(command);
      clear();
      const { event, session } = command;

      if (event._tag !== "ContextMenuChanged" || event.menu === null || session === undefined)
        return;
      const watch = new AbortController();

      const dismiss = () => {
        clear();
        report({ _tag: "ContextMenuPicked", id: null, session });
      };

      pending = { command, watch };

      for (const name of ["mousedown", "scroll", "resize"])
        target.addEventListener(name, dismiss, { capture: true, signal: watch.signal });
    },
    install: (handler: PageReceiver): void => {
      render = handler;
      const command = pending?.command;

      clear();

      if (command !== undefined) handler(command);
    },
  };
}
