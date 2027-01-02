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
</script>

<!-- There before its first entry, or that one is not read out. -->
<div role="status" aria-atomic="false" data-testid="wake-notice">
  {#each wake.entries as entry (entry.id)}
    <WakeEntryCard {entry} />
  {/each}
</div>
