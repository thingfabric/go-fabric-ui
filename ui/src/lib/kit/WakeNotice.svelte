<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The requests that wait for a sleeping device (FabricUI.wake), whatever
     page sent them: the offer to wait, the time left with a cancel, and how
     each ended. A host renders it once, in the frame around the pages;
     without it no page offers to wait. -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { useFabricUI } from "../context";
  import Button from "./Button.svelte";
  import { closedWakes, keepClosedWakes } from "./wake-closed";
  import type { WakeEntry } from "../wake.svelte";
  import WakeEntryCard from "./WakeEntryCard.svelte";

  const { t, wake, controller } = useFabricUI();
  $effect(() => wake.mount());

  let region = $state<HTMLElement | null>(null);

  let closed = $state.raw(closedWakes());
  function close(ids: string[]) {
    closed = ids;
    keepClosedWakes(ids);
  }
  // The next administrator is told of them again.
  onDestroy(controller.onReset(() => close([])));

  // Entries come in the order they began.
  const NEWEST = 3;
  const shown = $derived(wake.entries.filter((e) => e.own || e.state !== "ended" || !closed.includes(e.id)));
  const ended = $derived(shown.filter((e) => e.state === "ended"));
  const older = $derived(new Set(ended.slice(0, -NEWEST).map((e) => e.id)));
  let unfolded = $state(false);

  /** The card of id goes: the focus goes on to its neighbour, or back to what before was. */
  async function dismissed(id: string, before: Element | null) {
    if (ended.some((e) => e.id === id)) close([...closed.filter((x) => x !== id), id]);
    const cards = [...(region?.querySelectorAll<HTMLElement>("[data-wake]") ?? [])];
    const i = cards.findIndex((c) => c.dataset.wake === id);
    // What was asked for is enabled again only after the page heard of it.
    await new Promise((r) => setTimeout(r));
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = [cards[i + 1], cards[i - 1], before].find((e) => e instanceof HTMLElement && e !== document.body && e.isConnected && !e.matches(":disabled"));
    ((next as HTMLElement | undefined) ?? region)?.focus();
  }
</script>

{#snippet card(entry: WakeEntry)}
  <WakeEntryCard {entry} onDismissed={(before) => void dismissed(entry.id, before)} />
{/snippet}

<!-- There before its first entry, or that one is not read out. -->
<div bind:this={region} role="status" aria-atomic="false" tabindex="-1" class="sticky top-0 z-30 -mx-1 max-h-[50dvh] overflow-y-auto px-1" data-testid="wake-notice">
  {#each shown.filter((e) => !older.has(e.id)) as entry (entry.id)}
    {@render card(entry)}
  {/each}
  {#if older.size > 0}
    <Button size="sm" variant="ghost" class="mb-3" aria-expanded={unfolded} onclick={() => (unfolded = !unfolded)}>{t("wake.more", { n: older.size })}</Button>
    {#if unfolded}
      {#each shown.filter((e) => older.has(e.id)) as entry (entry.id)}
        {@render card(entry)}
      {/each}
    {/if}
  {/if}
</div>
