<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The controller's software updates (issues #107 and #108).
     On top, one row per commissioned node: the version it runs, the
     version the last check found, its queue entry with the transfer's
     progress, the consent to the found update and the node's check error;
     "Check all" is POST /controller/updates/check. Below, while the source
     serves them (capabilities.update_images, contract 0.19.0), the images
     the OTA provider has stored — read-only, the host uploads and removes
     them. The found updates are the server's (contract 0.21.0,
     UpdateQueue.available_updates): they survive a tab switch, a reload
     and a restart of the server, and the stream's update events reload
     them (issue #115). -->
<script lang="ts">
  import { onMount } from "svelte";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import { ApiError, type AvailableUpdate, type ControllerNodeSummary, type StoredImage } from "../../api/client";
  import { formatDate } from "../../kit/dates";
  import type { DataColumn } from "../../kit/data-table";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import DataTable from "../../kit/DataTable.svelte";
  import DeniedState from "../../kit/DeniedState.svelte";
  import EmptyState from "../../kit/EmptyState.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import { formatBytes, hexId, nodeName } from "./format";
  import { named } from "../../i18n";

  const { t, toast, client, controller } = useFabricUI();

  // A check or a consent runs: the buttons wait for it.
  let checking = $state(false);
  // The nodes whose consent runs.
  let consenting = $state<Set<string>>(new Set());

  const imagesServed = $derived(controller.status?.capabilities.update_images === true);
  let images = $state<StoredImage[] | null>(null);
  let imagesLoading = $state(false);
  let imagesError = $state<string | null>(null);
  let imagesNotServed = $state(false);
  let imagesSeq = 0;

  async function loadImages() {
    const mine = ++imagesSeq;
    imagesLoading = true;
    imagesError = null;
    try {
      const list = await client.updateImages();
      if (mine === imagesSeq) images = list.images;
    } catch (err) {
      if (mine !== imagesSeq) return;
      if (err instanceof ApiError && err.status === 501) imagesNotServed = true;
      else imagesError = problemText(t, err);
    } finally {
      if (mine === imagesSeq) imagesLoading = false;
    }
  }

  // Admin routes only (0.10.0): without admin rights nothing is asked.
  const allowed = () => !controller.adminDenied;
  onMount(() => {
    if (!allowed()) return;
    void controller.loadNodes();
    void controller.loadUpdates();
  });
  // The image list once the status says it is served (the status may
  // arrive after the page).
  let imagesAsked = false;
  $effect(() => {
    if (imagesServed && !imagesAsked && allowed()) {
      imagesAsked = true;
      void loadImages();
    }
  });

  const availableOf = (id: string) => controller.foundFor(id);
  const checkErrorOf = (id: string): string | undefined => controller.checkErrorFor(id);
  const queued = (id: string) => controller.updates?.queue.find((u) => u.node_id_hex === id);
  const versionText = (s: string | undefined, n: number) => s || String(n);

  async function checkAll() {
    checking = true;
    try {
      const res = await controller.checkUpdates();
      if (res.updates.length === 0 && !res.errors?.length) toast.info(t("controller.updates.none_available"));
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      checking = false;
    }
  }

  async function consent(u: AvailableUpdate) {
    if (consenting.has(u.node_id_hex)) return;
    consenting = new Set([...consenting, u.node_id_hex]);
    try {
      await controller.consentUpdate(u);
      toast.success(t("controller.updates.consented"));
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      const next = new Set(consenting);
      next.delete(u.node_id_hex);
      consenting = next;
    }
  }

  const columns: DataColumn<ControllerNodeSummary>[] = $derived([
    { key: "name", label: t("controller.updates.col_node"), sortable: true, title: true, get: (n) => nodeName(n) },
    { key: "node_id", label: t("controller.nodes.col_node_id"), sortable: true, get: (n) => n.node_id_hex },
    { key: "current", label: t("controller.updates.col_current"), sortable: true, get: (n) => n.software_version ?? "" },
    { key: "available", label: t("controller.updates.col_available"), get: (n) => availableOf(n.node_id_hex)?.software_version_string ?? "" },
    { key: "queue", label: t("controller.updates.col_queue"), get: (n) => queued(n.node_id_hex)?.status ?? "" },
    { key: "action", label: "", align: "right", cellClass: "reflow-actions" },
  ]);

  function rangeText(im: StoredImage): string {
    const min = im.min_applicable;
    const max = im.max_applicable;
    if (min !== undefined && max !== undefined) return t("controller.updates.range", { min, max });
    if (min !== undefined) return t("controller.updates.range_from", { min });
    if (max !== undefined) return t("controller.updates.range_to", { max });
    return t("controller.updates.range_any");
  }
  const modeVariant = (m: StoredImage["mode"]) => (m === "prod" ? "success" : m === "test" ? "warning" : "muted");

  const imageColumns: DataColumn<StoredImage>[] = $derived([
    { key: "product", label: t("controller.updates.col_product"), sortable: true, title: true, get: (im) => `${hexId(im.vendor_id)} ${hexId(im.product_id)}` },
    { key: "version", label: t("controller.updates.col_version"), get: (im) => versionText(im.software_version_string, im.software_version) },
    { key: "mode", label: t("controller.updates.col_mode"), sortable: true, get: (im) => im.mode },
    { key: "size", label: t("controller.updates.col_size"), numeric: true, get: (im) => im.size },
    { key: "range", label: t("controller.updates.col_range"), get: (im) => rangeText(im) },
  ]);
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if controller.adminDenied}
  <DeniedState />
{:else if controller.updates && !controller.updates.available}
  <EmptyState message={t("controller.updates.unavailable")} />
{:else}
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-lg font-semibold text-[var(--ha-primary-text-color)]">{t("controller.updates.title")}</h2>
      <Button variant="outline" disabled={checking} onclick={() => void checkAll()}>{t("controller.updates.check_all")}</Button>
    </div>

    {#if controller.nodesLoading && controller.nodes.length === 0}
      <LoadingState message={t("common.loading")} />
    {:else if controller.nodesError}
      <ErrorState message={controller.nodesError} onRetry={() => void controller.loadNodes()} />
    {:else}
      <Card class="p-4" data-testid="controller-updates">
        <DataTable
          rows={controller.nodes}
          {columns}
          rowKey={(n) => n.node_id_hex}
          persistKey="controller-updates"
          emptyMessage={t("controller.updates.nodes_empty")}
          initialSort={{ key: "name", asc: true }}
        >
          {#snippet cell(n, col)}
            {const id = $derived(n.node_id_hex)}
            {#if col.key === "name"}
              <span class="text-[var(--ha-primary-text-color)]">{nodeName(n)}</span>
            {:else if col.key === "node_id"}
              <span class="font-mono text-xs text-[var(--ha-secondary-text-color)]">0x{id}</span>
            {:else if col.key === "current"}
              <span class="font-mono text-xs">{n.software_version ?? t("controller.updates.version_unknown")}</span>
            {:else if col.key === "available"}
              {const a = $derived(availableOf(id))}
              {const failed = $derived(checkErrorOf(id))}
              <span class="inline-flex flex-col gap-0.5">
                {#if a}
                  <span class="font-mono text-xs" data-testid="updates-row-found">{versionText(a.software_version_string, a.software_version)}</span>
                  <span class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.updates.found_at", { date: formatDate(t, a.checked_at), version: a.node_software_version })}</span>
                {:else if failed === undefined}
                  <span class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.updates.no_update")}</span>
                {/if}
                {#if failed !== undefined}
                  <span class="text-sm text-[var(--fui-error-text)]" role="alert" data-testid="updates-row-error">{t("controller.updates.check_failed", { error: failed })}</span>
                {/if}
              </span>
            {:else if col.key === "queue"}
              {const q = $derived(queued(id))}
              {#if q}
                {const pct = $derived(controller.progressOf(id))}
                <span class="inline-flex flex-wrap items-center gap-1">
                  <Badge>{named(t, `controller.updates.status.${q.status}`, q.status)}</Badge>
                  <span class="text-xs">{t("controller.updates.version", { version: q.target_software_version })}</span>
                  {#if pct !== null}<span class="text-xs" data-testid="updates-row-progress">{pct}%</span>{/if}
                </span>
              {:else}
                <span class="text-xs text-[var(--ha-secondary-text-color)]">—</span>
              {/if}
            {:else if col.key === "action"}
              {const a = $derived(availableOf(id))}
              {#if a && !queued(id)}
                <Button size="sm" disabled={consenting.has(id)} onclick={() => void consent(a)}>
                  {t("controller.updates.consent", { version: versionText(a.software_version_string, a.software_version) })}
                </Button>
              {/if}
            {/if}
          {/snippet}
        </DataTable>
      </Card>
    {/if}

    {#if imagesServed && !imagesNotServed}
      <section class="space-y-3" data-testid="controller-update-images">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("controller.updates.images_title")}</h3>
          <Button variant="outline" size="sm" disabled={imagesLoading} onclick={() => void loadImages()}>{t("common.refresh")}</Button>
        </div>
        {#if imagesError}
          <ErrorState message={imagesError} onRetry={() => void loadImages()} />
        {:else if images === null}
          <LoadingState message={t("common.loading")} />
        {:else}
          <Card class="p-4">
            <DataTable rows={images} columns={imageColumns} rowKey={(im) => im.filename} emptyMessage={t("controller.updates.images_empty")}>
              {#snippet cell(im, col)}
                {#if col.key === "product"}
                  <span class="font-mono text-xs">{hexId(im.vendor_id)} / {hexId(im.product_id)}</span>
                {:else if col.key === "version"}
                  <span class="font-mono text-xs">{versionText(im.software_version_string, im.software_version)}</span>
                {:else if col.key === "mode"}
                  <Badge variant={modeVariant(im.mode)}>{named(t, `controller.updates.mode.${im.mode}`, im.mode)}</Badge>
                {:else if col.key === "size"}
                  {formatBytes(im.size)}
                {:else if col.key === "range"}
                  <span class="text-xs">{rangeText(im)}</span>
                {/if}
              {/snippet}
            </DataTable>
          </Card>
        {/if}
      </section>
    {/if}
  </div>
{/if}
