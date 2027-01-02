<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The requests that wait for a sleeping device (FabricUI.wake), whatever
     page sent them: the offer to wait, the time left with a cancel, and how
     each ended. A host renders it once, in the frame around the pages;
     without it no page offers to wait. -->
<script lang="ts">
  import { useFabricUI } from "../context";
  import WakeEntryCard from "./WakeEntryCard.svelte";

  const { wake } = useFabricUI();
  $effect(() => wake.mount());

  let region = $state<HTMLElement | null>(null);

  /** The card of id goes: the focus goes on to its neighbour, or back to what before was. */
  async function dismissed(id: string, before: Element | null) {
    const cards = [...(region?.querySelectorAll<HTMLElement>("[data-wake]") ?? [])];
    const i = cards.findIndex((c) => c.dataset.wake === id);
    // What was asked for is enabled again only after the page heard of it.
    await new Promise((r) => setTimeout(r));
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = [cards[i + 1], cards[i - 1], before].find((e) => e instanceof HTMLElement && e !== document.body && e.isConnected && !e.matches(":disabled"));
    ((next as HTMLElement | undefined) ?? region)?.focus();
  }
</script>

<!-- There before its first entry, or that one is not read out. -->
<div bind:this={region} role="status" aria-atomic="false" tabindex="-1" data-testid="wake-notice">
  {#each wake.entries as entry (entry.id)}
    <WakeEntryCard {entry} onDismissed={(before) => void dismissed(entry.id, before)} />
  {/each}
</div>
