<script lang="ts">
  import Palette from "./Palette.svelte";
  import { app } from "../renderer/app/store.svelte";

  const opening = $derived(app.model.palette.opening);
</script>

{#if opening}
  <Palette {opening} />
{/if}
