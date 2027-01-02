<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- One node: its record and properties, endpoints, the inventory from
     the controller's image, the events it delivered, a targeted attribute reader, commands, ACL, bindings, ICD, sharing the node with another
     system (the tab "window", whose key old links carry), the fabrics on it and its pending updates — one
     tab each. The page reloads the node when the stream names it.
     "Rename" writes the node's NodeLabel (issue #115, RenameNode). A node
     that is not connected and has a reachability report shows the
     offline hint above the tabs (OfflineHint, contract 0.24.0). The header
     says whether the node can control others and opens the link page with the
     node chosen, as the source or as what a switch shall control (contract
     0.28.0). -->
<script lang="ts">
  import DeniedState from "../../kit/DeniedState.svelte";
  import { untrack } from "svelte";
  import { linkWizardHref, useFabricUI } from "../../context";
  import { problemText, timeText } from "../problem";
  import { ApiError, type ControllerNodeDetail } from "../../api/client";
  import Badge from "../../kit/Badge.svelte";
  import Card from "../../kit/Card.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import Tabs from "../../kit/Tabs.svelte";
  import Button from "../../kit/Button.svelte";
  import { nodeName } from "./format";
  import { isControllable } from "./link-words";
  import RenameNode from "./RenameNode.svelte";
  import { labelDraft } from "./node-label";
  import { controllerNodeScope } from "../../unsaved.svelte";
  import OfflineHint from "./OfflineHint.svelte";
  import Overview from "./node/Overview.svelte";
  import Endpoints from "./node/Endpoints.svelte";
  import Inventory from "./node/Inventory.svelte";
  import Events from "./node/Events.svelte";
  import Attributes from "./node/Attributes.svelte";
  import Commands from "./node/Commands.svelte";
  import Acl from "./node/Acl.svelte";
  import Bindings from "./node/Bindings.svelte";
  import Window from "./node/Window.svelte";
  import Icd from "./node/Icd.svelte";
  import Fabrics from "./node/Fabrics.svelte";
  import Updates from "./node/Updates.svelte";
  import { named } from "../../i18n";
  import { inOrder } from "../../reads";
  import { followEpoch } from "../follow.svelte";

  let { nodeId, tab = "overview", endpoint }: { nodeId: string; tab?: string; endpoint?: number } = $props();

  const { t, client, controller, routes, unsaved, wake } = useFabricUI();

  const TABS = ["overview", "endpoints", "inventory", "events", "attributes", "commands", "acl", "bindings", "icd", "window", "fabrics", "updates"] as const;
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
  // When the node was seen to leave; null while it is connected, or when it was away from the start.
  let leftAt = $state<number | null>(null);
  // Counts what makes old what the tabs read from the device: its returns,
  // and the ends of requests that waited for it.
  let returns = $state(0);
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

  const reads = inOrder();

  async function load() {
    const turn = reads.next();
    try {
      const d = await client.controllerNode(nodeId);
      if (!turn.take()) return;
      // A label typed on an earlier visit is still in its dialog.
      if (!detail && labelDraft(unsaved, t, controllerNodeScope(d.node.node_id_hex), d.node).changed) renaming = true;
      const was = detail?.node.connection;
      const is = d.node.connection;
      if (was === "connected" && is !== "connected") leftAt = Date.now();
      if (is === "connected") {
        leftAt = null;
        if (was !== undefined && was !== "connected") returns++;
      }
      detail = d;
      error = null;
    } catch (err) {
      // What is shown stays, with what was typed into it, unless the node is gone.
      if (turn.newest && (!detail || (err instanceof ApiError && err.status === 404))) error = problemText(t, err);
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
        reads.drop();
        detail = null;
        leftAt = null;
        error = null;
        focus = undefined;
        renaming = false;
      }
      void load();
    });
  });

  // Whoever sent it: what the tabs read is from before it.
  const ends = $derived(wake.entries.filter((e) => e.state === "ended" && e.outcome?.sent !== false && e.subject.node.toLowerCase() === nodeId.toLowerCase()).map((e) => e.id));
  const counted = new Set(untrack(() => ends));
  $effect(() => {
    const fresh = ends.filter((id) => !counted.has(id));
    for (const id of fresh) counted.add(id);
    if (fresh.length > 0) untrack(() => returns++);
  });

  followEpoch(
    () => controller.nodeEpoch(nodeId),
    load,
    () => nodeId,
  );

  // The ends the link page opens with: the node, and its endpoint when only
  // one fits. Binding (0x001E) and a client cluster make a source.
  const canLink = $derived(controller.status?.capabilities.links === true && detail !== null && !detail.node.decommission_unfinished);
  const only = (eps: { endpoint: number }[]) => (eps.length === 1 ? { endpoint: eps[0].endpoint } : {});
  const sourceHref = $derived.by(() => {
    if (!detail || !canLink || detail.node.link_source !== "capable") return null;
    const eps = detail.endpoints.filter((e) => (e.client_clusters?.length ?? 0) > 0 && e.clusters.some((c) => c.id === 0x001e));
    return linkWizardHref(routes, { source: { node_id_hex: detail.node.node_id_hex, ...only(eps) } });
  });
  const targetHref = $derived.by(() => {
    const eps = detail && canLink ? detail.endpoints.filter(isControllable) : [];
    return detail && eps.length > 0 ? linkWizardHref(routes, { target: { node_id_hex: detail.node.node_id_hex, ...only(eps) } }) : null;
  });
  const ENTRY =
    "inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-[var(--fui-primary-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ha-primary-color)] sm:min-h-9";

  const items = $derived(TABS.map((k) => ({ key: k, label: t(`controller.node.tab.${k}`) })));
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if controller.adminDenied}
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
      {#if detail.node.link_source}
        <Badge variant={detail.node.link_source === "capable" ? "default" : "muted"} title={named(t, `controller.links.badge.${detail.node.link_source}_hint`, "")}>{named(t, `controller.links.badge.${detail.node.link_source}`, detail.node.link_source)}</Badge>
      {/if}
      {#if !renaming}
        <Button size="sm" variant="ghost" onclick={() => (renaming = true)} data-testid="node-rename">{t("controller.rename.action")}</Button>
      {/if}
      {#if sourceHref}<a class={ENTRY} href={sourceHref} data-testid="node-link">{t("controller.links.action.link")}</a>{/if}
      {#if targetHref}<a class={ENTRY} href={targetHref} data-testid="node-be-controlled">{t("controller.links.action.be_controlled")}</a>{/if}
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
    <OfflineHint {nodeId} node={detail.node} />
    {#if detail.node.connection !== "connected" && !detail.node.disabled}
      <p class="text-sm text-[var(--ha-secondary-text-color)]" role="status" data-testid="node-away">
        {#if detail.node.asleep}
          {t("controller.asleep.hint")}
          {#if detail.node.next_check_in}{t("controller.asleep.next", { time: timeText(t, detail.node.next_check_in) })}{/if}
        {:else}
          {leftAt === null ? t("controller.node.away") : t("controller.node.away_since", { time: timeText(t, leftAt) })}
        {/if}
      </p>
    {/if}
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
      {:else if active === "commands"}
        <Commands {nodeId} {detail} />
      {:else if active === "acl"}
        <Acl {nodeId} {detail} {returns} />
      {:else if active === "bindings"}
        <Bindings {nodeId} {detail} {returns} />
      {:else if active === "window"}
        <Window {nodeId} />
      {:else if active === "icd"}
        <Icd {nodeId} {detail} {returns} />
      {:else if active === "fabrics"}
        <Fabrics {nodeId} {detail} {returns} />
      {:else if active === "updates"}
        <Updates {nodeId} />
      {/if}
    </div>
    {/key}
  {/if}
</div>
{/if}
