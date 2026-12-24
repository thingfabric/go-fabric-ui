<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- One node: its record and properties, endpoints, the inventory from
     the controller's image, the events it delivered, a targeted attribute reader, ACL, bindings, ICD, sharing the node with another
     system (the tab "window", whose key old links carry), the fabrics on it and its pending updates — one
     tab each. The page reloads the node when the stream names it.
     "Rename" writes the node's NodeLabel (issue #115, RenameNode). A node
     that is not connected and has a reachability report shows the
     offline hint above the tabs (OfflineHint, contract 0.24.0). -->
<script lang="ts">
  import DeniedState from "../../kit/DeniedState.svelte";
  import { untrack } from "svelte";
  import { useFabricUI } from "../../context";
  import { errorText } from "../../store.svelte";
  import type { ControllerNodeDetail } from "../../api/client";
  import Badge from "../../kit/Badge.svelte";
  import Card from "../../kit/Card.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import Tabs from "../../kit/Tabs.svelte";
  import Button from "../../kit/Button.svelte";
  import { nodeName } from "./format";
  import RenameNode from "./RenameNode.svelte";
  import OfflineHint from "./OfflineHint.svelte";
  import Overview from "./node/Overview.svelte";
  import Endpoints from "./node/Endpoints.svelte";
  import Inventory from "./node/Inventory.svelte";
  import Events from "./node/Events.svelte";
  import Attributes from "./node/Attributes.svelte";
  import Acl from "./node/Acl.svelte";
  import Bindings from "./node/Bindings.svelte";
  import Window from "./node/Window.svelte";
  import Icd from "./node/Icd.svelte";
  import Fabrics from "./node/Fabrics.svelte";
  import Updates from "./node/Updates.svelte";

  let { nodeId, tab = "overview", endpoint }: { nodeId: string; tab?: string; endpoint?: number } = $props();

  const { t, client, controller, routes } = useFabricUI();

  const TABS = ["overview", "endpoints", "inventory", "events", "attributes", "acl", "bindings", "icd", "window", "fabrics", "updates"] as const;
  type Tab = (typeof TABS)[number];
  const isTab = (v: string): v is Tab => (TABS as readonly string[]).includes(v);

  // The route's tab, and a click on a tab (or the endpoints tab's jump to
  // the inventory) until the route names another: a new tab for the same
  // node is followed, as the nodes page does.
  let chosen = $state<Tab | null>(null);
  const active = $derived<Tab>(chosen ?? (isTab(tab) ? tab : "overview"));
  $effect(() => {
    void tab;
    chosen = null;
  });
  let detail = $state<ControllerNodeDetail | null>(null);
  let error = $state<string | null>(null);
  // The endpoint the endpoints tab opened the inventory at.
  // The route's endpoint (?endpoint=, a match in the nodes list) is the
  // first one.
  let focus = $state<number | undefined>(untrack(() => endpoint));
  $effect(() => {
    const e = endpoint;
    untrack(() => {
      if (e !== undefined) focus = e;
    });
  });
  // The rename dialog is open.
  let renaming = $state(false);

  // The label is written: the page shows it at once and reads the node
  // and the list again, which the subscription's report confirms.
  function renamed(label: string) {
    renaming = false;
    if (detail) detail = { ...detail, node: { ...detail.node, node_label: label } };
    void load();
    void controller.loadNodes();
  }

  // A newer load wins: an older answer (a stream reload, a retry, the
  // previous node's) that arrives last is dropped.
  let seq = 0;

  async function load() {
    const mine = ++seq;
    const id = nodeId;
    error = null;
    try {
      const d = await client.controllerNode(id);
      if (mine === seq) detail = d;
    } catch (err) {
      if (mine === seq) error = errorText(err);
    }
  }

  // A new nodeId on a mounted page: nothing of the previous node stays.
  // detail = null unmounts the tab, so the tab mounts again on the new
  // node and loads its own state.
  let shown = untrack(() => nodeId);
  $effect(() => {
    const id = nodeId;
    untrack(() => {
      if (id !== shown) {
        shown = id;
        detail = null;
        error = null;
        focus = undefined;
        renaming = false;
      }
      void load();
    });
  });

  // An event about this node reloads it.
  $effect(() => {
    void controller.revision;
    if (untrack(() => controller.changed) === nodeId && untrack(() => detail) !== null) untrack(() => void load());
  });

  const items = $derived(TABS.map((k) => ({ key: k, label: t(`controller.node.tab.${k}`) })));
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if controller.status !== null && !controller.isAdmin}
  <DeniedState />
{:else}
<div class="space-y-4">
  <a href={routes.controllerNodes} class="text-sm text-[var(--fui-primary-text)] hover:underline">← {t("controller.node.back")}</a>
  {#if error}
    <ErrorState message={error} onRetry={() => void load()} />
  {:else if !detail}
    <LoadingState message={t("common.loading")} />
  {:else}
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="text-lg font-medium text-[var(--ha-primary-text-color)]" data-testid="node-title">{nodeName(detail.node)}</h2>
      {#if !renaming}
        <Button size="sm" variant="ghost" onclick={() => (renaming = true)} data-testid="node-rename">{t("controller.rename.action")}</Button>
      {/if}
    </div>
    {#if renaming}
      <RenameNode node={detail.node} onDone={renamed} onCancel={() => (renaming = false)} />
    {/if}
    {#if detail.node.decommission_unfinished}
      <Card class="p-3" data-testid="decommission-unfinished">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="warning">{t("controller.nodes.unfinished")}</Badge>
          <span class="text-[var(--ha-primary-text-color)]">{t("controller.nodes.unfinished_hint")}</span>
          <a href={routes.controllerNodes} class="text-[var(--fui-primary-text)] hover:underline">{t("controller.node.back")}</a>
        </div>
      </Card>
    {/if}
    <OfflineHint {nodeId} connection={detail.node.connection} />
    <Tabs {items} {active} onSelect={(k) => (chosen = isTab(k) ? k : "overview")} ariaLabel={t("controller.node.tabs")} />
    <!-- Keyed by the node as well: a tab never outlives the node it loaded. -->
    {#key nodeId}
    <div class="mt-2">
      {#if active === "overview"}
        <Overview {detail} />
      {:else if active === "endpoints"}
        <Endpoints
          {detail}
          onInventory={(n) => {
            focus = n;
            chosen = "inventory";
          }}
        />
      {:else if active === "inventory"}
        <Inventory {nodeId} {detail} {focus} />
      {:else if active === "events"}
        <Events {nodeId} {detail} />
      {:else if active === "attributes"}
        <Attributes {nodeId} {detail} />
      {:else if active === "acl"}
        <Acl {nodeId} />
      {:else if active === "bindings"}
        <Bindings {nodeId} {detail} />
      {:else if active === "window"}
        <Window {nodeId} />
      {:else if active === "icd"}
        <Icd {nodeId} />
      {:else if active === "fabrics"}
        <Fabrics {nodeId} />
      {:else if active === "updates"}
        <Updates {nodeId} />
      {/if}
    </div>
    {/key}
  {/if}
</div>
{/if}
