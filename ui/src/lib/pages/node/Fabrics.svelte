<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The commissioned fabrics, removing one, and the maintenance actions
     (reassemble, remove all pairings). Ported from openccu-loom
     assets/ui/src/routes/matter/MatterFabrics.svelte:1-209 at b40b289a:
     the vendor name from the server, the node id from its exact hex twin,
     the confirmations before every destructive action. A host that wires
     an erase (Status.erase, contract 0.7.0) offers it beside the reset:
     two confirmations naming the node and its fabric count, then a notice
     while the status is polled until the node answers again — the erase
     ends the node and the host brings a new one or restarts; the page
     then reads everything again, as after a gap in its stream. -->
<script lang="ts">
  import DeniedState from "../../kit/DeniedState.svelte";
  import { onDestroy, onMount } from "svelte";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import type { Fabric } from "../../api/client";
  import type { DataColumn } from "../../kit/data-table";
  import { withId } from "../../kit/utils";
  import { mayPass } from "../../reads";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import DataTable from "../../kit/DataTable.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";

  const { t, toast, confirm, client, node, nodes, routes } = useFabricUI();

  // How often the status is asked while an erased node comes back.
  const ERASE_POLL_MS = 2000;

  // The writes here are admin routes: without admin rights (the token of
  // token mode, or the host's verdict) the page offers none of them.
  const isAdmin = $derived(node.isAdmin);

  onMount(() => {
    void node.loadFabrics();
    // A host page that mounts the fabrics alone has not read the status.
    if (node.status === null && !node.statusLoading) void node.loadStatus();
  });

  // The server owns the vendor table, so one list cannot drift from the
  // other; the raw id is the fallback.
  function vendorName(f: Fabric): string {
    return f.vendor_name || `0x${f.vendor_id.toString(16).toUpperCase().padStart(4, "0")}`;
  }

  // Controllers print node ids as 16-digit hex; the exact value travels in
  // node_id_hex, the number is only a fallback.
  function nodeIdHex(f: Fabric): string {
    if (f.node_id_hex) return `0x${f.node_id_hex.toUpperCase()}`;
    return `0x${f.node_id.toString(16).toUpperCase().padStart(16, "0")}`;
  }

  // A JSON number carries 53 bits: without the hex twin an id above that
  // was rounded before it reached the page.
  function nodeIdExact(f: Fabric): boolean {
    return Boolean(f.node_id_hex) || Number.isSafeInteger(f.node_id);
  }

  let busy = $state(false);

  async function reassemble() {
    busy = true;
    try {
      await node.reassemble();
      toast.success(t("node.maint.reassemble_done"));
      await node.loadStatus();
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  async function factoryReset() {
    const ok = await confirm({
      title: t("node.maint.reset_confirm"),
      body: t("node.maint.reset_confirm_body", { label: nodeAsked() }),
      destructive: true,
      confirmLabel: t("node.maint.reset_confirm_label"),
    });
    if (!ok) return;
    busy = true;
    try {
      await client.factoryReset();
      toast.success(t("node.maint.reset_done"));
      await node.loadFabrics();
      await node.loadStatus();
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  // erased is set from the erase's 204 until the status answers again.
  let erased = $state(false);
  let poll: ReturnType<typeof setTimeout> | null = null;
  // A page destroyed while the poll's read is in flight schedules nothing
  // more and resyncs nothing.
  let destroyed = false;
  onDestroy(() => {
    destroyed = true;
    if (poll) clearTimeout(poll);
  });

  // The node's entry in the list; without a key it is the default, the first.
  const entry = () => (client.nodeKey === undefined ? nodes.list[0] : nodes.find(client.nodeKey));

  function nodeLabel(): string {
    return entry()?.label ?? node.status?.config?.label ?? client.nodeKey ?? t("node.maint.erase_this_node");
  }

  /** The node in a question: its label and its key, which no other node has. */
  function nodeAsked(): string {
    const key = client.nodeKey ?? entry()?.key;
    return key === undefined ? nodeLabel() : withId(nodeLabel(), key);
  }

  function waitForNode() {
    poll = setTimeout(async () => {
      poll = null;
      try {
        await client.status();
      } catch {
        if (!destroyed) waitForNode();
        return;
      }
      if (destroyed) return;
      erased = false;
      // A new node: everything the page holds of the old one is read
      // again, as after a gap in the stream. The host ends the old node's
      // stream, and its reconnect resyncs too.
      node.resync();
    }, ERASE_POLL_MS);
  }

  async function erase() {
    const name = nodeLabel();
    const label = nodeAsked();
    const count = node.status?.fabric_count ?? node.fabrics.length;
    const first = await confirm({
      title: t("node.maint.erase_confirm", { label }),
      body: t("node.maint.erase_confirm_body", { label, count }),
      destructive: true,
      confirmLabel: t("node.maint.erase"),
    });
    if (!first) return;
    const second = await confirm({
      title: t("node.maint.erase_again", { label }),
      body: t("node.maint.erase_again_body", { count }),
      destructive: true,
      confirmLabel: t("node.maint.erase_confirm_label"),
    });
    if (!second) return;
    busy = true;
    try {
      await client.erase();
      // The erased node's window and its codes are gone with it.
      node.resetCommissioning();
      toast.success(t("node.maint.erase_done", { label: name }));
      erased = true;
      waitForNode();
    } catch (err) {
      // A refusal began nothing. After any other failure the server may have
      // begun: what stands is the node's to say.
      toast.error(mayPass(err) ? `${problemText(t, err)} ${t("node.maint.erase_unfinished")}` : problemText(t, err));
      node.resync();
    } finally {
      busy = false;
    }
  }

  // The fabrics whose removal is being asked or sent: their Remove is
  // disabled, so a double click asks once and deletes once.
  let removing = $state<Set<number>>(new Set());

  async function unpair(f: Fabric) {
    if (removing.has(f.fabric_index)) return;
    removing = new Set([...removing, f.fabric_index]);
    try {
      const ok = await confirm({
        title: t("node.fabric.unpair_confirm"),
        // The controller chooses the label; the vendor, the index and the
        // node id say which row it is.
        body: t("node.fabric.unpair_confirm_body", {
          vendor: vendorName(f),
          index: f.fabric_index,
          label: withId(f.label || t("node.fabric.label_unknown"), nodeIdHex(f)),
          node: nodeAsked(),
        }),
        destructive: true,
        confirmLabel: t("common.remove"),
      });
      if (!ok) return;
      await client.removeFabric(f.fabric_index);
      toast.success(t("node.fabric.unpaired"));
      await node.loadFabrics();
      await node.loadStatus();
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      const next = new Set(removing);
      next.delete(f.fabric_index);
      removing = next;
    }
  }

  const columns: DataColumn<Fabric>[] = $derived([
    { key: "vendor", label: t("node.fabrics.col_vendor"), sortable: true, title: true, get: (f) => vendorName(f) },
    { key: "label", label: t("node.fabrics.col_label"), sortable: true, get: (f) => f.label || t("node.fabric.label_unknown") },
    { key: "fabric", label: t("node.fabrics.col_fabric"), sortable: true, get: (f) => f.fabric_index },
    // Sorted on the zero-padded hex: fixed width makes lexical order numeric.
    { key: "node_id", label: t("node.fabrics.col_node_id"), sortable: true, get: (f) => nodeIdHex(f) },
    ...(isAdmin ? [{ key: "action", label: "", align: "right" as const, cellClass: "reflow-actions" }] : []),
  ]);
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if node.adminDenied}
  <DeniedState />
{:else}
<div class="space-y-6">
  {#if node.fabricsLoading && node.fabrics.length === 0}
    <LoadingState message={t("common.loading")} />
  {:else if node.fabricsError}
    <ErrorState message={node.fabricsError} onRetry={() => void node.loadFabrics()} />
  {:else}
    <Card class="p-4">
      <DataTable
        rows={node.fabrics}
        {columns}
        rowKey={(f) => String(f.fabric_index)}
        persistKey="node-fabrics"
        emptyMessage={t("node.fabrics.empty")}
        emptyIcon="mdi:link"
        initialSort={{ key: "vendor", asc: true }}
      >
        {#snippet cell(fabric, col)}
          {#if col.key === "vendor"}
            <span class="text-[var(--ha-primary-text-color)]">{vendorName(fabric)}</span>
          {:else if col.key === "label"}
            <span class={fabric.label ? "text-[var(--ha-primary-text-color)]" : "text-[var(--ha-secondary-text-color)]"}>
              {fabric.label || t("node.fabric.label_unknown")}
            </span>
          {:else if col.key === "fabric"}
            <span class="text-[var(--ha-secondary-text-color)]">{fabric.fabric_index}</span>
          {:else if col.key === "node_id"}
            <span class="inline-flex flex-wrap items-center gap-1">
              <span class="font-mono text-xs text-[var(--ha-secondary-text-color)]">{nodeIdHex(fabric)}</span>
              {#if !nodeIdExact(fabric)}
                <Badge variant="warning" title={t("node.fabrics.node_id_rounded_hint")}>{t("node.fabrics.node_id_rounded")}</Badge>
              {/if}
            </span>
          {:else if col.key === "action"}
            <Button size="sm" variant="ghost" class="text-[var(--fui-error-text)]" disabled={removing.has(fabric.fabric_index)} onclick={() => void unpair(fabric)}>
              {t("common.remove")}
            </Button>
          {/if}
        {/snippet}
      </DataTable>
    </Card>
  {/if}

  {#if isAdmin}
  <Card class="p-4">
    <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("node.maint.title")}</h3>
    <div class="flex flex-wrap items-center gap-3">
      <Button variant="outline" onclick={() => void reassemble()} disabled={busy}>{t("node.maint.reassemble")}</Button>
      <span class="text-xs text-[var(--ha-secondary-text-color)]">{t("node.maint.reassemble_hint")}</span>
    </div>
    <div class="mt-3 flex flex-wrap items-center gap-3">
      <Button variant="outline-destructive" onclick={() => void factoryReset()} disabled={busy}>{t("node.maint.reset")}</Button>
      <span class="text-xs text-[var(--ha-secondary-text-color)]">{t("node.maint.reset_hint")}</span>
    </div>
    {#if node.status?.erase}
      <div class="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="outline-destructive" onclick={() => void erase()} disabled={busy || erased} data-testid="node-erase">{t("node.maint.erase")}</Button>
        <span class="text-xs text-[var(--ha-secondary-text-color)]">{t("node.maint.erase_hint")}</span>
      </div>
    {/if}
    {#if erased}
      <p class="mt-3 text-sm text-[var(--fui-warning-text)]" data-testid="node-erased" role="status">{t("node.maint.erase_waiting")}</p>
    {/if}
  </Card>
  {/if}

  <div class="rounded-[var(--ha-radius-card)] border border-[var(--ha-divider-color)] bg-[var(--ha-secondary-background-color)] p-4">
    <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("node.fabric.share")}</h3>
    <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("node.fabric.share_hint")}</p>
    <a href={routes.pair} data-testid="share-link" class="mt-3 inline-flex items-center text-sm font-medium text-[var(--fui-primary-text)] hover:underline">
      {t("node.fabric.share_go")}
    </a>
  </div>
</div>
{/if}
