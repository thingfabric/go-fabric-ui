<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The node as a graph (GET /node/topology): the node, its Aggregator,
     the bridged devices and their parts on one side, the fabrics and the
     sessions their controllers hold on the other. A node's link leads to
     the page that already lists it. The graph reloads when the stream
     reports a session, a fabric or the endpoints changing (the store's
     graph epoch, one move per burst). -->
<script lang="ts">
  import DeniedState from "../../kit/DeniedState.svelte";
  import { untrack } from "svelte";
  import { refHref, useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import type { TopologyGraph, TopologyNode } from "../../api/client";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import EmptyState from "../../kit/EmptyState.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import Badge from "../../kit/Badge.svelte";
  import Graph from "../../kit/Graph.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import { inOrder } from "../../reads";
  import { followEpoch, unlessSame } from "../follow.svelte";

  type Props = { follow?: (href: string) => void };
  let { follow }: Props = $props();

  const { t, toast, client, node, routes } = useFabricUI();

  let loading = $state(true);
  let error = $state<string | null>(null);
  // Replaced as a whole, never changed in place.
  let graph = $state.raw<TopologyGraph | null>(null);

  const reads = inOrder();

  // The former graph is not the one of a node that is not started (0.23.0).
  const pending = $derived(node.status?.state === "pending");
  $effect(() => {
    if (pending) untrack(forget);
    else untrack(() => void load());
  });
  function forget() {
    reads.drop();
    graph = null;
    error = null;
    loading = false;
  }

  async function load() {
    if (pending) return;
    const turn = reads.next();
    // A reload keeps the drawn graph until the new one arrives.
    if (!graph) loading = true;
    error = null;
    try {
      const g = await client.topology();
      if (turn.take()) graph = unlessSame(graph, g);
    } catch (err) {
      // With a graph drawn, a failed reload keeps it: the failure is a
      // toast, as on the controller's network.
      if (!turn.newest) return;
      if (graph) toast.error(problemText(t, err));
      else error = problemText(t, err);
    } finally {
      if (turn.newest) loading = false;
    }
  }

  followEpoch(() => node.graphEpoch, load);

  // Nothing but the node and its Aggregator: no device, no controller.
  const empty = $derived(!!graph && !graph.nodes.some((n) => n.kind !== "node" && n.kind !== "aggregator"));
  const hrefOf = (n: TopologyNode) => refHref(n.ref, routes);
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if node.adminDenied}
  <DeniedState />
{:else}
<Card class="p-4">
  <div class="flex items-center justify-between gap-2">
    <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("node.topology.title")}</h3>
    <Button variant="outline" size="sm" onclick={() => void load()} disabled={loading || pending}>{t("common.refresh")}</Button>
  </div>
  <p class="mt-1 text-sm text-[var(--ha-secondary-text-color)]">{t("node.topology.hint")}</p>
  <div class="mt-3">
    {#if pending}
      <div data-testid="topology-pending">
        <Badge variant="warning">{t("node.status.pending")}</Badge>
        <p class="mt-2 text-sm text-[var(--ha-primary-text-color)]">{node.status?.pending_reason || t("node.status.pending_hint")}</p>
      </div>
    {:else if loading}
      <LoadingState message={t("common.loading")} />
    {:else if error}
      <ErrorState message={error} onRetry={() => void load()} />
    {:else if graph && empty}
      <EmptyState message={t("node.topology.empty")} />
    {:else if graph}
      <Graph {graph} {hrefOf} {follow} label={t("node.topology.graph_label")} />
    {/if}
  </div>
</Card>
{/if}
