<script lang="ts">
  import Setup from "./Setup.svelte";
  import { app } from "../renderer/app/store.svelte";

  const choices = $derived(app.model.setup.choices);
  const options = $derived(app.model.setup.options);
</script>

{#if choices && options}
  <Setup model={app.model.setup} {choices} {options} />
{/if}
