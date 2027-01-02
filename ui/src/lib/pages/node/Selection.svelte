<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The host's selection: which items the node exposes. Generic over the
     provider's schema — its columns, its filters, its groups — with search,
     bulk selection, a dirty map, a preview of the verdicts before anything
     is written, and the save/discard bar. Ported from openccu-loom
     assets/ui/src/routes/matter/MatterExposureList.svelte:1-584 at
     b40b289a: the host's fixed columns, kind filter and per-item conflict
     hints become the schema's columns and filters; the class chips become a
     value filter per filterable column; Preview before Apply is new, and so
     are list-valued fields (Column.multi, Filter.multi) and the host's
     warnings above the list. Items whose verdict is unmappable — nothing
     the host could expose now — are hidden until the toggle above the list
     shows them (0.2.5). A host without a selection gets the page all the
     same when it says why (Status.exposure_reason, 0.5.0). -->
<script lang="ts">
  import DeniedState from "../../kit/DeniedState.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import type { Item, VerdictState } from "../../api/client";
  import type { DataColumn } from "../../kit/data-table";
  import type { IconName } from "../../kit/icons";
  import { makeTextMatcher } from "../../kit/utils";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import DataTable from "../../kit/DataTable.svelte";
  import EmptyState from "../../kit/EmptyState.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import Icon from "../../kit/Icon.svelte";
  import Input from "../../kit/Input.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import Select from "../../kit/Select.svelte";
  import HostWarnings from "./HostWarnings.svelte";
  import { distinctValues, fieldMatches, itemValues } from "./fields";
  import { ticksOf } from "./ticks.svelte";
  import { draft, nodeScope } from "../../unsaved.svelte";

  const { t, toast, node, client, unsaved } = useFabricUI();
  // Preview and apply are admin routes: without admin rights (the token of
  // token mode, or the host's verdict) the list is read-only.
  const isAdmin = $derived(node.isAdmin);

  // A host without a selection says so in its status; the page then
  // loads nothing.
  const unavailable = $derived(node.status !== null && !node.status.exposure);

  onMount(() => {
    // The status carries the host's warnings; a host page that mounts the
    // selection alone has not loaded it yet.
    if (node.status === null && !node.statusLoading) void node.loadStatus();
  });

  // The selection loads once the status says the host serves one — or
  // could not say (a failed status read loads it all the same), so a node
  // without a selection is never asked for one.
  let exposureRequested = false;
  $effect(() => {
    if (exposureRequested) return;
    if (node.status === null && (node.statusLoading || node.statusError === null)) return;
    exposureRequested = true;
    if (!unavailable) void node.loadExposure();
  });

  const ALL = "__all__";
  let search = $state("");
  let showUnmappable = $state(false);
  let filterValues = $state<Record<string, string>>({});
  const ticks = ticksOf(node);
  const selected = $derived(ticks.keys);
  // The open drawer: the item's key and what was typed over it.
  type Drawer = { key: string | null; name: string; enabled: boolean };
  const edit = draft<Drawer & { from: string }>(unsaved, {
    scope: nodeScope(client.nodeKey),
    key: "drawer",
    initial: () => ({ key: null, name: "", enabled: false, from: "" }),
    changed: (v) => v.key !== null && JSON.stringify([v.name, v.enabled]) !== v.from,
    name: () => t("unsaved.name.label"),
  });
  const drawer = $derived(edit.value.key === null ? undefined : node.items.find((i) => i.key === edit.value.key));
  // An item the host no longer offers takes its drawer with it.
  $effect(() => {
    if (edit.value.key !== null && !drawer && node.schema !== null && !node.exposureLoading) untrack(() => edit.clear());
  });
  let previewItems = $state<Item[] | null>(null);
  let previewing = $state(false);
  // Also one begun on an earlier visit of the page.
  const saving = $derived(node.saving);

  const schema = $derived(node.schema);

  // The host's columns, a repeated key dropped (the first stands): the
  // contract does not say the keys are unique, and the table keys its
  // columns by them.
  const schemaColumns = $derived((schema?.columns ?? []).filter((c, i, all) => all.findIndex((x) => x.key === c.key) === i));

  // The value filters: the host's fixed filters, then one per filterable
  // column with the distinct values the items carry — for a list-valued
  // column the individual values, not their combinations.
  type ValueFilter = { field: string; label: string; multi: boolean; options: { value: string; label: string }[] };
  const valueFilters = $derived.by<ValueFilter[]>(() => {
    if (!schema) return [];
    const out: ValueFilter[] = schema.filters.map((f) => ({ field: f.field, label: f.label, multi: !!f.multi, options: f.options }));
    for (const col of schema.columns) {
      if (!col.filter || out.some((f) => f.field === col.key)) continue;
      const values = distinctValues(node.items, col.key, !!col.multi);
      out.push({ field: col.key, label: col.label, multi: !!col.multi, options: values.map((v) => ({ value: v, label: v })) });
    }
    return out;
  });
  const multiField = $derived(new Set(valueFilters.filter((f) => f.multi).map((f) => f.field)));
  const multiColumn = $derived(new Set(schemaColumns.filter((c) => c.multi).map((c) => "field:" + c.key)));

  // The item as the page shows it: with its pending change applied.
  function current(item: Item): Item {
    const p = node.pending.get(item.key);
    if (!p) return item;
    return { ...item, enabled: p.enabled, name: p.name ?? item.name };
  }

  // The items nothing could expose now; hidden unless the toggle shows them.
  const unmappableCount = $derived(node.items.filter((i) => i.verdict.state === "unmappable").length);

  const filtered = $derived.by(() => {
    const match = makeTextMatcher(search);
    return node.items.filter((item) => {
      if (!showUnmappable && item.verdict.state === "unmappable") return false;
      for (const [field, value] of Object.entries(filterValues)) {
        if (value !== ALL && !fieldMatches(item, field, value, multiField.has(field))) return false;
      }
      if (!search.trim()) return true;
      const it = current(item);
      return [it.name, it.group, it.verdict.device_type_name, ...Object.values(it.fields), ...Object.values(it.lists ?? {}).flat()].some((v) => v && match(v));
    });
  });

  type StateInfo = { icon: IconName; color: string; label: string };

  function stateInfo(item: Item): StateInfo {
    const it = current(item);
    const s = it.verdict.state;
    if (s === "unmappable") return { icon: "mdi:cancel", color: "text-[var(--ha-error-color)]", label: t("node.selection.state_unmappable") };
    if (it.enabled && s === "mappable") return { icon: "mdi:check-circle", color: "text-[var(--ha-success-color)]", label: t("node.selection.state_exposed") };
    if (it.enabled && s === "partially_mappable") return { icon: "mdi:alert-circle", color: "text-[var(--ha-warning-color)]", label: t("node.selection.state_partial") };
    return { icon: "mdi:circle-outline", color: "text-[var(--ha-disabled-text-color)]", label: t("node.selection.state_available") };
  }

  function verdictHint(s: VerdictState): string {
    if (s === "unmappable") return t("node.selection.unmappable_hint");
    if (s === "partially_mappable") return t("node.selection.partially_mappable_hint");
    return t("node.selection.mappable_hint");
  }

  const legend = $derived<StateInfo[]>([
    { icon: "mdi:check-circle", color: "text-[var(--ha-success-color)]", label: t("node.selection.state_exposed") },
    { icon: "mdi:alert-circle", color: "text-[var(--ha-warning-color)]", label: t("node.selection.state_partial") },
    { icon: "mdi:circle-outline", color: "text-[var(--ha-disabled-text-color)]", label: t("node.selection.state_available") },
    { icon: "mdi:cancel", color: "text-[var(--ha-error-color)]", label: t("node.selection.state_unmappable") },
  ]);

  const bulkable = (item: Item) => item.verdict.state !== "unmappable";

  function toggleSelect(item: Item) {
    if (!bulkable(item)) return;
    const next = new Set(selected);
    if (next.has(item.key)) next.delete(item.key);
    else next.add(item.key);
    ticks.keys = next;
  }

  function selectAll() {
    ticks.keys = new Set([...selected, ...filtered.filter(bulkable).map((i) => i.key)]);
  }

  // The ticked rows, those the filter hides among them.
  const ticked = $derived(node.items.filter((i) => selected.has(i.key) && bulkable(i)));
  const tickedHidden = $derived.by(() => {
    const visible = new Set(filtered.map((i) => i.key));
    return ticked.filter((i) => !visible.has(i.key)).length;
  });

  // A change after Preview makes the preview stale: it goes, so Apply
  // never writes what was not previewed.
  function bulkSet(enabled: boolean) {
    for (const item of ticked) node.markDirty(item, { enabled });
    ticks.keys = new Set();
    previewItems = null;
  }

  // The drawer is a modal dialog: focus moves into it, Tab stays in it,
  // Escape closes it, and focus returns to the row's button.
  let drawerEl = $state<HTMLElement | null>(null);
  let drawerOpener: HTMLElement | null = null;

  function openDrawer(item: Item) {
    const it = current(item);
    drawerOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    edit.value = { key: item.key, name: it.name, enabled: it.enabled, from: JSON.stringify([it.name, it.enabled]) };
    void tick().then(() => document.getElementById("fui-drawer-name")?.focus());
  }

  function closeDrawer() {
    edit.clear();
    const back = drawerOpener;
    drawerOpener = null;
    if (back?.isConnected) void tick().then(() => back.focus());
  }

  function drawerKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeDrawer();
      return;
    }
    if (e.key !== "Tab" || !drawerEl) return;
    const focusable = [...drawerEl.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [tabindex]:not([tabindex='-1'])")].filter(
      (el) => !el.hasAttribute("disabled"),
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function saveDrawer() {
    if (!drawer) return;
    node.markDirty(drawer, { enabled: edit.value.enabled, name: edit.value.name });
    previewItems = null;
    closeDrawer();
  }

  async function preview() {
    previewing = true;
    // Every change replaces the map: an answer to an older one is not shown,
    // as Apply writes the changes there are, not the ones asked about.
    const of = node.pending;
    try {
      const items = await node.preview();
      if (node.pending === of) previewItems = items;
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      previewing = false;
    }
  }

  async function apply() {
    try {
      const applied = await node.saveBulk();
      previewItems = null;
      // Stored, but the rebuild failed: not in effect (Applied.reassembled false, 0.10.0).
      if (node.exposureNotInEffect) toast.error(t("node.selection.not_in_effect"));
      else toast.success(t("node.selection.saved_toast", { count: applied }));
    } catch (err) {
      // What is shown has changed: it is previewed anew.
      previewItems = null;
      if (node.conflicts.length === 0) toast.error(problemText(t, err));
    }
  }

  function takeOut(key: string) {
    node.discardChange(key);
    previewItems = null;
  }

  function discard() {
    node.discardDirty();
    previewItems = null;
  }

  const before = (key: string) => node.items.find((i) => i.key === key);
  const verdictMoved = (a: Item | undefined, b: Item) =>
    !a || a.verdict.state !== b.verdict.state || a.verdict.device_type !== b.verdict.device_type || a.verdict.reason !== b.verdict.reason;

  const columns: DataColumn<Item>[] = $derived([
    ...(isAdmin ? [{ key: "select", label: t("node.selection.col_select") }] : []),
    { key: "state", label: t("node.selection.col_state"), align: "center", get: (i) => stateInfo(i).label },
    { key: "name", label: t("node.selection.col_name"), sortable: true, title: true, get: (i) => current(i).name },
    ...schemaColumns.map((c) => ({
      key: "field:" + c.key,
      label: c.label,
      sortable: true,
      get: (i: Item) => (c.multi ? itemValues(i, c.key).join(", ") : (i.fields[c.key] ?? "")),
    })),
    { key: "device_type", label: t("node.selection.col_device_type"), sortable: true, get: (i) => i.verdict.device_type_name || "—" },
  ]);
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if node.adminDenied}
  <DeniedState />
{:else}
{#snippet groupHeader(group: string, rows: Item[])}
  <div class="flex flex-wrap items-center gap-2">
    <span class="font-semibold text-[var(--ha-primary-text-color)]">{group || "—"}</span>
    <span
      class="ml-auto rounded-full bg-[var(--ha-card-background-color)] px-2 py-0.5 text-[10px] tabular-nums text-[var(--ha-secondary-text-color)]"
      aria-label={t("node.selection.group_count", { count: rows.length })}>{rows.length}</span
    >
  </div>
{/snippet}

{#snippet itemCell(item: Item, col: DataColumn<Item>)}
  {#if col.key === "select"}
    <label class="flex items-center justify-center">
      <input
        type="checkbox"
        checked={selected.has(item.key)}
        disabled={saving || !bulkable(item)}
        title={bulkable(item) ? undefined : t("node.selection.unmappable_checkbox_title")}
        onclick={(e) => {
          e.stopPropagation();
          toggleSelect(item);
        }}
        class="h-5 w-5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        aria-label={t("node.selection.select_row")}
      />
    </label>
  {:else if col.key === "state"}
    {const si = $derived(stateInfo(item))}
    <span class="inline-flex justify-center"><Icon name={si.icon} size={18} class={si.color} aria-label={si.label} title={si.label} /></span>
  {:else if col.key === "name"}
    {#if isAdmin}
      <button type="button" class="text-left hover:underline" disabled={saving} onclick={() => openDrawer(item)}>
        <span class="text-[var(--ha-primary-text-color)]">{current(item).name}</span>
        {#if node.pending.has(item.key)}
          <span class="ml-1 text-xs text-[var(--fui-primary-text)]">{t("common.modified")}</span>
        {/if}
      </button>
      {#if node.pending.has(item.key)}
        <Button size="sm" variant="ghost" disabled={saving} aria-label={t("node.selection.take_out_label", { name: current(item).name })} onclick={() => takeOut(item.key)}>{t("node.selection.take_out")}</Button>
      {/if}
    {:else}
      <span class="text-[var(--ha-primary-text-color)]">{current(item).name}</span>
    {/if}
  {:else if col.key === "device_type"}
    <span class="text-[var(--ha-secondary-text-color)]">{item.verdict.device_type_name || "—"}</span>
  {:else if multiColumn.has(col.key)}
    {const values = $derived(itemValues(item, col.key.slice("field:".length)))}
    {#if values.length === 0}
      <span class="text-[var(--ha-secondary-text-color)]">—</span>
    {:else}
      <span class="inline-flex flex-wrap gap-1">
        {#each values as v, i (i)}<Badge variant="muted">{v}</Badge>{/each}
      </span>
    {/if}
  {:else}
    <span class="text-[var(--ha-secondary-text-color)]">{col.get?.(item) || "—"}</span>
  {/if}
{/snippet}

{#if unavailable}
  <EmptyState message={t("node.selection.unavailable")} />
  <!-- The host's own reason (Status.exposure_reason, 0.5.0), in its language. -->
  {#if node.status?.exposure_reason}
    <p class="mt-2 text-center text-sm text-[var(--ha-secondary-text-color)]" data-testid="exposure-reason">{node.status.exposure_reason}</p>
  {/if}
{:else if node.exposureLoading && !schema}
  <LoadingState message={t("common.loading")} />
{:else if node.exposureError}
  <ErrorState message={node.exposureError} onRetry={() => void node.loadExposure()} />
{:else if schema}
  <HostWarnings warnings={node.status?.warnings ?? []} collapsed />
  {#if node.stranded.length > 0 && isAdmin}
    <Card class="mb-3 p-3" data-testid="selection-stranded">
      <h3 class="text-sm font-medium text-[var(--ha-primary-text-color)]">{t("node.selection.stranded")}</h3>
      <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("node.selection.stranded_hint")}</p>
      <ul class="mt-2 space-y-1">
        {#each node.stranded as s, i (i)}
          <li class="flex flex-wrap items-center gap-2 text-sm">
            <span class="min-w-0 break-words text-[var(--ha-primary-text-color)]">{s.update.name ?? s.name}</span>
            <Badge variant="warning">{t(s.reason === "gone" ? "node.selection.gone" : "node.selection.unmappable")}</Badge>
            <Button size="sm" variant="ghost" disabled={saving} aria-label={t("node.selection.take_out_label", { name: s.update.name ?? s.name })} onclick={() => takeOut(s.key)}>{t("node.selection.take_out")}</Button>
          </li>
        {/each}
      </ul>
    </Card>
  {/if}
  {#if node.conflicts.length > 0 && isAdmin}
    <p class="mb-3 rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="selection-conflict">
      {t("node.selection.conflict", { names: node.conflicts.map((k) => before(k)?.name ?? k).join(", ") })}
    </p>
  {/if}
  {#if node.exposureNotInEffect}
    <p class="mb-3 rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="note" data-testid="selection-not-in-effect">
      {t("node.selection.not_in_effect")}
    </p>
  {/if}
  <div class="mb-3 flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-2">
      <Input placeholder={t("node.selection.search_placeholder")} bind:value={search} class="w-full sm:w-64" />
      {#each valueFilters as f, fi (fi)}
        <Select
          class="w-auto"
          value={filterValues[f.field] ?? ALL}
          ariaLabel={f.label}
          onValueChange={(v) => (filterValues = { ...filterValues, [f.field]: v })}
          options={[{ value: ALL, label: `${f.label}: ${t("node.selection.filter_all")}` }, ...f.options]}
        />
      {/each}
      {#if unmappableCount > 0}
        <label class="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ha-secondary-text-color)]">
          <input type="checkbox" bind:checked={showUnmappable} class="h-4 w-4 cursor-pointer" />
          {t("node.selection.show_unmappable", { count: unmappableCount })}
        </label>
      {/if}
    </div>
    {#if isAdmin}
    <div class="flex flex-wrap items-center gap-2">
      {#if ticked.length > 0}
        <span class="text-xs text-[var(--ha-secondary-text-color)]" data-testid="selected-count">
          {tickedHidden > 0 ? t("node.selection.selected_hidden", { count: ticked.length, hidden: tickedHidden }) : t("node.selection.selected", { count: ticked.length })}
        </span>
        <Button size="sm" disabled={saving} onclick={() => bulkSet(true)}>{t("node.selection.bulk_expose")}</Button>
        <Button size="sm" variant="outline" disabled={saving} onclick={() => bulkSet(false)}>{t("node.selection.bulk_hide")}</Button>
        <Button size="sm" variant="ghost" onclick={() => (ticks.keys = new Set())}>{t("common.cancel")}</Button>
      {:else}
        <Button size="sm" variant="ghost" onclick={selectAll}>{t("node.selection.select_all")}</Button>
      {/if}
      {#if node.hasDirty}
        <div class="ml-auto flex flex-wrap items-center gap-2" data-testid="save-bar">
          <span class="text-xs text-[var(--ha-secondary-text-color)]">{t("node.selection.pending", { count: node.pending.size })}</span>
          <Button size="sm" disabled={previewing || saving} onclick={() => void preview()}>{t("node.selection.preview")}</Button>
          <Button size="sm" variant="outline" disabled={saving} onclick={discard}>{t("node.selection.discard")}</Button>
        </div>
      {/if}
    </div>
    {/if}
  </div>

  {#if previewItems && isAdmin}
    <Card class="mb-4 p-4" data-testid="preview">
      <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("node.selection.preview_title")}</h3>
      <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">{t("node.selection.preview_hint")}</p>
      <ul class="mt-3 space-y-2">
        {#each previewItems as after, pi (pi)}
          {const was = $derived(before(after.key))}
          <li class="flex flex-wrap items-center gap-2 text-sm">
            <span class="font-medium text-[var(--ha-primary-text-color)]">{after.name}</span>
            <Badge variant={after.enabled ? "success" : "muted"}>
              {after.enabled ? t("node.selection.state_exposed") : t("node.selection.state_available")}
            </Badge>
            <span class="text-xs text-[var(--ha-secondary-text-color)]">{after.verdict.device_type_name || "—"} · {verdictHint(after.verdict.state)}</span>
            {#if verdictMoved(was, after)}
              <Badge variant="warning">{t("node.selection.preview_changed")}</Badge>
            {/if}
            {#if after.verdict.reason}
              <span class="w-full text-xs text-[var(--ha-secondary-text-color)]">{after.verdict.reason}</span>
            {/if}
          </li>
        {/each}
      </ul>
      <div class="mt-4 flex gap-2">
        <Button size="sm" disabled={saving} onclick={() => void apply()}>{saving ? t("common.saving") : t("node.selection.apply")}</Button>
        <Button size="sm" variant="outline" disabled={saving} onclick={() => (previewItems = null)}>{t("node.selection.back")}</Button>
      </div>
    </Card>
  {/if}

  {#if filtered.length === 0}
    <EmptyState message={t("node.selection.empty")} icon="mdi:list-checks" />
  {:else}
    <Card class="p-4">
      <div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ha-secondary-text-color)]">
        <span class="font-semibold">{t("node.selection.legend")}:</span>
        {#each legend as li, i (i)}
          <span class="inline-flex items-center gap-1"><Icon name={li.icon} size={14} class={li.color} /><span>{li.label}</span></span>
        {/each}
      </div>
      <DataTable
        rows={filtered}
        {columns}
        rowKey={(i) => i.key}
        cell={itemCell}
        groupBy={schema.groups ? (i) => i.group : undefined}
        groupHeader={schema.groups ? groupHeader : undefined}
        rowClass={(i) => (selected.has(i.key) ? "bg-[var(--ha-secondary-background-color)]" : "")}
        persistKey="node-selection"
        emptyMessage={t("node.selection.empty")}
      />
    </Card>
  {/if}
{:else}
  <EmptyState message={t("node.selection.unavailable")} />
{/if}

{#if drawer}
  {const item = $derived(current(drawer))}
  <div class="fixed inset-0 z-40 bg-black/30" onclick={closeDrawer} role="presentation"></div>
  <div
    bind:this={drawerEl}
    class="fixed right-0 top-0 z-50 flex h-full w-full max-w-sm flex-col overflow-y-auto border-l border-[var(--ha-divider-color)] bg-[var(--ha-card-background-color)]"
    role="dialog"
    aria-modal="true"
    aria-label={t("node.selection.drawer_aria")}
    tabindex="-1"
    onkeydown={drawerKeydown}
  >
    <div class="flex items-center justify-between border-b border-[var(--ha-divider-color)] p-4">
      <h2 class="text-base font-semibold text-[var(--ha-primary-text-color)]">{drawer.name}</h2>
      <button type="button" class="rounded-md p-2 hover:bg-[var(--ha-secondary-background-color)]" onclick={closeDrawer} aria-label={t("common.close")}>✕</button>
    </div>
    <div class="flex-1 space-y-4 p-4">
      <div>
        <label for="fui-drawer-name" class="mb-1 block text-xs font-semibold text-[var(--ha-secondary-text-color)]">{t("node.selection.name")}</label>
        <Input id="fui-drawer-name" bind:value={edit.value.name} placeholder={drawer.name} />
      </div>
      <div class="flex items-center gap-3">
        <input
          type="checkbox"
          id="fui-drawer-enabled"
          bind:checked={edit.value.enabled}
          disabled={item.verdict.state === "unmappable"}
          title={item.verdict.state === "unmappable" ? t("node.selection.unmappable_checkbox_title") : undefined}
          class="cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        />
        <label for="fui-drawer-enabled" class="text-sm text-[var(--ha-primary-text-color)]">{t("node.selection.exposed")}</label>
      </div>
      <div>
        <p class="mb-1 text-xs font-semibold text-[var(--ha-secondary-text-color)]">{t("node.selection.drawer_state")}</p>
        <p class="text-sm text-[var(--ha-primary-text-color)]">{verdictHint(item.verdict.state)}</p>
        {#if item.verdict.reason}
          <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">{item.verdict.reason}</p>
        {/if}
      </div>
      {#if item.source}
        <div>
          <p class="mb-1 text-xs font-semibold text-[var(--ha-secondary-text-color)]">{t("node.selection.drawer_source")}</p>
          <p class="text-sm text-[var(--ha-primary-text-color)]">{item.source}</p>
        </div>
      {/if}
      {#if item.verdict.device_type}
        <div>
          <p class="mb-1 text-xs font-semibold text-[var(--ha-secondary-text-color)]">{t("node.selection.drawer_device_type")}</p>
          <p class="text-sm text-[var(--ha-primary-text-color)]">{item.verdict.device_type_name}</p>
        </div>
      {/if}
      {#if item.verdict.clusters.length > 0}
        <div>
          <p class="mb-1 text-xs font-semibold text-[var(--ha-secondary-text-color)]">{t("node.selection.drawer_clusters")}</p>
          <p class="font-mono text-sm text-[var(--ha-primary-text-color)]">
            {item.verdict.clusters.map((c) => `0x${c.toString(16).toUpperCase().padStart(4, "0")}`).join(" · ")}
          </p>
        </div>
      {/if}
    </div>
    <div class="flex gap-2 border-t border-[var(--ha-divider-color)] p-4">
      <Button size="sm" disabled={saving} onclick={saveDrawer}>{t("common.save")}</Button>
      <Button size="sm" variant="outline" onclick={closeDrawer}>{t("common.cancel")}</Button>
    </div>
  </div>
{/if}
{/if}
