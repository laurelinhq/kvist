<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import CompletionMenu from "../shared/completion/CompletionMenu.svelte";
  import { NO_REACH, shadowReach } from "../shared/completion/shadow-reach";
  import type { CompletionCandidate } from "../shared/schema/completion";
  import { Msg } from "./overlay.program";
  import { app } from "../renderer/app/store.svelte";

  /**
   * Report the unrounded height and the shadow's reach, so main need not
   * model row styles. Called again with each new theme: a new shadow resizes
   * nothing, so the observer alone would miss it.
   */
  const reportSize =
    (_theme: number): Attachment<HTMLElement> =>
    (node) => {
      const view = node.ownerDocument.defaultView;

      if (!view) return;

      const report = (): void => {
        const list = node.firstElementChild;
        const reach = list === null ? NO_REACH : shadowReach(view.getComputedStyle(list).boxShadow);
        const height = node.getBoundingClientRect().height;

        app.dispatch(Msg.cases.ListMeasured.make({ height, reach }));
      };

      const observer = new view.ResizeObserver(report);
      observer.observe(node);
      report();

      return () => observer.disconnect();
    };

  const margin: Attachment<HTMLElement> = (node) => {
    const view = node.ownerDocument.defaultView;

    const press = (event: PointerEvent) => {
      const list = node.firstElementChild;

      if (!list || !event.composedPath().includes(list)) app.dispatch(Msg.cases.MarginPressed.make({}));
    };

    view?.addEventListener("pointerdown", press);

    return () => view?.removeEventListener("pointerdown", press);
  };

  function accept(candidate: CompletionCandidate): void {
    app.dispatch(Msg.cases.RowClicked.make({ candidate }));
  }

  const state = $derived(app.model.overlay.state);
  const inset = $derived(app.model.overlay.inset);
  const theme = $derived(app.model.ui.theme);
</script>

<div
  class="kv-completion-slot"
  {@attach reportSize(theme)}
  {@attach margin}
  style:left="{inset?.left ?? 0}px"
  style:top={inset?.edge === "bottom" ? null : `${inset?.offset ?? 0}px`}
  style:bottom={inset?.edge === "bottom" ? `${inset.offset}px` : null}
  style:width={inset === null ? null : `${inset.width}px`}
>
  {#if state && inset}
    <CompletionMenu
      candidates={state.candidates}
      index={state.index}
      grow={state.grow}
      onaccept={accept}
      acceptOnPress
    />
  {/if}
</div>
