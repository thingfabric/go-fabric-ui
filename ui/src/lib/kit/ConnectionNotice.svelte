<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- Says that what the pages show may be old: the connection that keeps it
     current is lost (NodeStore.live, ControllerStore.live). Nothing while it is
     there, being opened, or a host's channel does not tell. -->
<script lang="ts">
  import { useT } from "../context";
  import type { LiveState } from "../store.svelte";
  import { formatDate } from "./dates";
  import { cn } from "./utils";

  let { live, class: className }: { live: LiveState; class?: string } = $props();
  const t = useT();

  const today = (ms: number) => new Date(ms).toDateString() === new Date().toDateString();
  const text = $derived(live.asOf === null ? t("connection.lost_unknown") : t("connection.lost", { time: formatDate(t, live.asOf, today(live.asOf) ? "time" : "datetime") }));
</script>

{#if live.state === "lost"}
  <p class={cn("rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]", className)} role="status" data-testid="connection-lost">{text}</p>
{/if}
