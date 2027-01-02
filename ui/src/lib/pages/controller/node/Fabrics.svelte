<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- Every fabric on the node, ours marked; removing another
     administrator's. Ours goes with decommissioning. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { useFabricUI } from "../../../context";
  import { createWake } from "../wake.svelte";
  import AsleepNotice from "../AsleepNotice.svelte";
  import { problemText } from "../../problem";
  import type { ControllerNodeDetail, NodeFabric } from "../../../api/client";
  import type { DataColumn } from "../../../kit/data-table";
  import Badge from "../../../kit/Badge.svelte";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import DataTable from "../../../kit/DataTable.svelte";
  import ErrorState from "../../../kit/ErrorState.svelte";
  import LoadingState from "../../../kit/LoadingState.svelte";
  import { withId } from "../../../kit/utils";
  import { nodeWithId, vendorLabel } from "../format";
  import { followEpoch } from "../../follow.svelte";
  import { inOrder } from "../../../reads";

  let { nodeId, detail, returns = 0 }: { nodeId: string; detail: ControllerNodeDetail; returns?: number } = $props();
  const { t, toast, confirm, client, controller } = useFabricUI();

  const wake = createWake();

  let fabrics = $state<NodeFabric[] | null>(null);
  let error = $state<string | null>(null);
  // A removal in flight, from the question on: a second click sends no
  // second DELETE, as on the node's fabrics page.
  let busy = $state(false);

  const reads = inOrder();

  async function load(quiet = false) {
    if (!quiet) error = null;
    const turn = reads.next();
    try {
      const now = await (quiet ? client.nodeFabrics(nodeId) : wake.run("read", (c, wait) => c.nodeFabrics(nodeId, wait)));
      if (!turn.take()) return;
      fabrics = now.fabrics;
      error = null;
    } catch (err) {
      if (!quiet && (turn.newest || !fabrics)) error = problemText(t, err);
    }
  }
  onMount(() => void load());
  followEpoch(
    () => controller.gapEpoch + returns,
    () => (busy ? undefined : load(true)),
  );

  async function remove(f: NodeFabric) {
    if (busy) return;
    busy = true;
    try {
      await removeAsked(f);
    } finally {
      busy = false;
    }
  }

  async function removeAsked(f: NodeFabric) {
    const ok = await confirm({
      title: t("controller.fabrics.remove_confirm"),
      // The other administrator chooses the label: the vendor, the index and
      // the id say which entry of the list it is.
      body: `${t("controller.node.question", { node: nodeWithId(detail.node) })} ${t("controller.fabrics.remove_confirm_body", {
        vendor: vendorLabel(f.vendor_name, f.vendor_id),
        index: f.fabric_index,
        label: withId(f.label || t("node.fabric.label_unknown"), `0x${f.fabric_id_hex}`),
      })}`,
      destructive: true,
      confirmLabel: t("common.remove"),
    });
    if (!ok) return;
    try {
      await wake.run("send", (c, wait) => c.removeNodeFabric(nodeId, f.fabric_index, wait));
      toast.success(t("controller.fabrics.removed"));
      await load();
    } catch (err) {
      if (!wake.told(err)) toast.error(problemText(t, err));
    }
  }

  const columns: DataColumn<NodeFabric>[] = $derived([
    { key: "vendor", label: t("node.fabrics.col_vendor"), title: true, sortable: true, get: (f) => vendorLabel(f.vendor_name, f.vendor_id) },
    { key: "label", label: t("node.fabrics.col_label"), sortable: true, get: (f) => f.label },
    { key: "fabric", label: t("node.fabrics.col_fabric"), sortable: true, get: (f) => f.fabric_index },
    { key: "fabric_id", label: t("controller.fabrics.col_fabric_id"), get: (f) => f.fabric_id_hex },
    { key: "action", label: "", align: "right", cellClass: "reflow-actions" },
  ]);
</script>

<AsleepNotice {wake} />
{#if error}
  <ErrorState message={error} onRetry={() => void load()} />
{:else if !fabrics}
  {#if wake.waiting.length === 0}<LoadingState message={t("common.loading")} />{/if}
{:else}
  <Card class="p-4">
    <DataTable rows={fabrics} {columns} rowKey={(f) => String(f.fabric_index)} emptyMessage={t("node.fabrics.empty")} initialSort={{ key: "fabric", asc: true }}>
      {#snippet cell(f, col)}
        {#if col.key === "vendor"}
          <span class="inline-flex items-center gap-1">{vendorLabel(f.vendor_name, f.vendor_id)}{#if f.own}<Badge>{t("controller.fabrics.own")}</Badge>{/if}</span>
        {:else if col.key === "label"}
          {f.label}
        {:else if col.key === "fabric"}
          {f.fabric_index}
        {:else if col.key === "fabric_id"}
          <span class="font-mono text-xs">0x{f.fabric_id_hex}</span>
        {:else if col.key === "action"}
          {#if !f.own}
            <Button size="sm" variant="ghost" class="text-[var(--fui-error-text)]" disabled={busy} onclick={() => void remove(f)}>{t("common.remove")}</Button>
          {/if}
        {/if}
      {/snippet}
    </DataTable>
  </Card>
{/if}
