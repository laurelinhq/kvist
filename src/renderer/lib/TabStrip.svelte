<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import "./TabStrip.css";
  import Icon from "../../shared/icons/Icon.svelte";
  import Omnibox from "./Omnibox.svelte";
  import WindowControls from "./WindowControls.svelte";
  import { browser, browse, keys, layout, vim, windowControls } from "./stores.svelte";
  import { elementDirection, type Region } from "../../shared/layout";
  import { siteLabel } from "../../shared/url";

  let { region }: { region: Region } = $props();

  const tabs = $derived(browser.tabs);
  const activeId = $derived(browser.activeId);
  const activeUrl = $derived(browser.active?.url ?? "");
  const activeSite = $derived(siteLabel(activeUrl));

  // Set by the keyboard reveal, read once by the strip as it renders.
  let focusOnReveal = false;

  // Only an auto-hidden strip tracks the pointer; a fixed one has nothing to reveal.
  function hovered(): void {
    if (layout.tabsAutohide) layout.tabStripHovered();
  }

  function left(): void {
    if (layout.tabsAutohide) layout.tabStripLeft();
  }

  function reveal(): void {
    focusOnReveal = true;
    layout.tabStripHovered();
  }

  const takeFocus: Attachment<HTMLElement> = (nav) => {
    if (!focusOnReveal) return;
    focusOnReveal = false;

    const target =
      nav.querySelector<HTMLElement>(".kv-tab.is-active .kv-tab__label") ??
      nav.querySelector<HTMLElement>("button");

    target?.focus();
  };

  // Keyboard focus leaving tucks the strip again, unless the pointer still holds it.
  function onfocusout(event: FocusEvent & { currentTarget: HTMLElement }): void {
    const nav = event.currentTarget;
    const to = event.relatedTarget;

    if (to instanceof Node && nav.contains(to)) return;

    if (!nav.matches(":hover")) left();
  }
</script>

{#if layout.tabStrip === "shown"}
  <nav
    class={["kv-panel", "kv-tabstrip", `is-${elementDirection(region)}`]}
    data-label="tabs"
    onmouseenter={hovered}
    onmouseleave={left}
    {onfocusout}
    {@attach takeFocus}
  >
    <div class="kv-tabstrip__heading">
      {#if windowControls.native}
        <WindowControls />
      {/if}
      {#if vim.enabled && layout.tabStripShowsMode}
        <span class="kv-mode is-{vim.mode}">{vim.mode}</span>
      {/if}
    </div>
    {#if layout.tabStripAddress}
      <button
        class="kv-tabstrip__address"
        type="button"
        title={activeUrl || keys.title("Enter address", "focus.omnibox")}
        aria-label={activeUrl ? `Edit address ${activeUrl}` : "Enter address"}
        onclick={() => browse.editAddress()}
      >
        <Icon role="search" glyph=":" />
        <span class="kv-tabstrip__address-site" class:is-empty={activeSite === ""}
          >{activeSite || "enter url or search"}</span
        >
      </button>
    {/if}
    {#if layout.omniboxIntegrated}
      <Omnibox {region} integrated />
    {/if}
    {#each tabs as tab (tab.id)}
      <div class={["kv-tab", { "is-active": tab.id === activeId, "is-dormant": tab.dormant }]}>
        <button class="kv-tab__label" aria-label={tab.dormant ? `${tab.title} (dormant)` : undefined} onclick={() => browse.activateTab(tab.id)}>
          {#if tab.loading || !tab.favicon}
            <span class="kv-tab__marker" class:is-loading={tab.loading}
              >{#if tab.loading}<Icon role="loading" glyph="*" />{:else}<Icon role="page" glyph=">" />{/if}</span
            >
          {:else}
            <img class="kv-tab__favicon" src={tab.favicon} alt="" />
          {/if}
          <span class="kv-tab__title">{tab.title}</span>
        </button>
        <button
          class="kv-tab__close"
          title="Close tab"
          onclick={() => browse.closeTab(tab.id)}
        >
          <Icon role="close" glyph="x" />
        </button>
      </div>
    {/each}

    <button class="kv-tabstrip__new" title={keys.title("New tab", "tab.new")} onclick={() => browse.createTab()}>
      <Icon role="new-tab" glyph="+" />
    </button>
    <div class="kv-tabstrip__drag"></div>
    {#if !windowControls.native}
      <WindowControls />
    {/if}
  </nav>
{:else if layout.tabStrip === "tucked"}
  <button
    class={["kv-tabstrip-edge", `is-${elementDirection(region)}`]}
    type="button"
    aria-label="Show tabs"
    title="Show tabs"
    onmouseenter={hovered}
    onclick={reveal}
  ></button>
{/if}
