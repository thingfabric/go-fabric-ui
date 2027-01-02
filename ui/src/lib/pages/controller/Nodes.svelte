<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The commissioned nodes, in three tabs. The list: a table with filters by
     connection, vendor and ICD, and the actions an administrator takes on
     a node — rename (its NodeLabel, issue #115), interview, open a window
     for another administrator (on the node's page), disable or enable,
     decommission; for a node whose decommissioning was interrupted
     (contract 0.27.0) keep, forget or decommission again; a row opens the
     node's page. The links between the nodes (Links.svelte, contract
     0.28.0; the tab is there while the server serves them), linked as
     #/controller/nodes?tab=links; a badge says which node can control others.
     The network: the controller's network graph (Network.svelte), linked as
     #/controller/nodes?tab=network. -->
<script lang="ts">
  import DeniedState from "../../kit/DeniedState.svelte";
  import { onMount } from "svelte";
  import { useFabricUI } from "../../context";
  import { wakeSubject } from "./wake-subject";
  import { problemText } from "../problem";
  import { isNoAnswer, type ControllerNodeSummary } from "../../api/client";
  import type { DataColumn } from "../../kit/data-table";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import DataTable from "../../kit/DataTable.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import Select from "../../kit/Select.svelte";
  import Tabs from "../../kit/Tabs.svelte";
  import { connectionLabel, connectionVariant, isAway, nodeIdDecimal, nodeName, nodeWithId, vendorLabel } from "./format";
  import { makeTextMatcher } from "../../kit/utils";
  import Links from "./Links.svelte";
  import Network from "./Network.svelte";
  import RenameNode from "./RenameNode.svelte";
  import { named } from "../../i18n";

  type Props = { tab?: string; follow?: (href: string) => void };
  let { tab = "list", follow }: Props = $props();

  const { t, toast, confirm, client, controller, routes, wake } = useFabricUI();

  const TABS = ["list", "links", "network"] as const;
  type Tab = (typeof TABS)[number];
  const isTab = (v: string): v is Tab => (TABS as readonly string[]).includes(v);
  // The route's tab, and a click on a tab where no router follows the link.
  let chosen = $state<Tab | null>(null);
  const served = $derived(TABS.filter((k) => k !== "links" || controller.status?.capabilities.links === true));
  const wanted = $derived<Tab>(chosen ?? (isTab(tab) ? tab : "list"));
  const active = $derived<Tab>(served.includes(wanted) ? wanted : "list");
  $effect(() => {
    void tab;
    chosen = null;
  });
  const tabHref: Record<Tab, string> = { list: routes.controllerNodes, links: routes.controllerLinks, network: routes.controllerNetwork };
  const tabItems = $derived(served.map((k) => ({ key: k, label: t(`controller.nodes.tab.${k}`), href: tabHref[k] })));

  onMount(() => {
    void controller.loadNodes();
  });

  let connection = $state("");
  let vendor = $state("");
  let icd = $state("");
  // The nodes whose call runs: each node's buttons stay disabled until its
  // own call is done, whatever runs on other nodes.
  let busy = $state<Set<string>>(new Set());
  // The node the rename dialog is open for.
  let renaming = $state<ControllerNodeSummary | null>(null);

  const vendors = $derived([...new Set(controller.nodes.map((n) => vendorLabel(n.vendor_name, n.vendor_id)).filter(Boolean))].sort());

  // The search box's text: a match in a bridged device names its endpoint
  // under the node (contract 0.22.0).
  let query = $state("");
  const bridgedText = (n: ControllerNodeSummary) =>
    [n.serial_number, ...(n.bridged_devices ?? []).flatMap((b) => [b.serial_number, b.node_label])].filter(Boolean).join(" ");
  const bridgedMatches = (n: ControllerNodeSummary) => {
    if (!query.trim() || !n.bridged_devices) return [];
    const match = makeTextMatcher(query);
    return n.bridged_devices.filter((b) => [b.serial_number, b.node_label].some((v) => v !== undefined && match(v)));
  };

  const rows = $derived(
    controller.nodes.filter(
      (n) =>
        (!connection || (n.asleep ? "asleep" : n.connection) === connection) &&
        (!vendor || vendorLabel(n.vendor_name, n.vendor_id) === vendor) &&
        (!icd || (icd === "yes") === n.icd),
    ),
  );

  const connectionOptions = $derived([
    { value: "", label: t("controller.nodes.filter_all") },
    ...(["connected", "reconnecting", "waiting_for_discovery", "disconnected"] as const).map((s) => ({ value: s, label: connectionLabel(t, { connection: s }) })),
    { value: "asleep", label: t("controller.asleep.badge") },
  ]);
  const vendorOptions = $derived([{ value: "", label: t("controller.nodes.filter_all") }, ...vendors.map((v) => ({ value: v, label: v }))]);
  const icdOptions = $derived([
    { value: "", label: t("controller.nodes.filter_all") },
    { value: "yes", label: t("controller.nodes.icd_yes") },
    { value: "no", label: t("controller.nodes.icd_no") },
  ]);

  // The host's route, through its follow as the graph does: a hash built
  // from a router's path would be a URL the router does not know.
  function open(n: ControllerNodeSummary) {
    (follow ?? ((href: string) => location.assign(href)))(routes.controllerNode + n.node_id_hex);
  }

  async function act(n: ControllerNodeSummary, run: () => Promise<unknown>, done: string) {
    if (busy.has(n.node_id_hex)) return;
    busy = new Set([...busy, n.node_id_hex]);
    try {
      await run();
      toast.success(t(done));
      await controller.loadNodes();
    } catch (err) {
      if (!wake.told(err)) toast.error(problemText(t, err));
      // It may have been done all the same.
      if (isNoAnswer(err)) await controller.loadNodes();
    } finally {
      const next = new Set(busy);
      next.delete(n.node_id_hex);
      busy = next;
    }
  }

  // A stored onboarding code goes with the node (0.13.0).
  const withCode = (n: ControllerNodeSummary, body: string) => (n.has_onboarding_code ? `${body} ${t("controller.nodes.remove_confirm_code")}` : body);

  async function decommission(n: ControllerNodeSummary) {
    const ok = await confirm({
      title: t("controller.nodes.remove_confirm"),
      body: withCode(n, t("controller.nodes.remove_confirm_body", { name: nodeWithId(n) })),
      destructive: true,
      confirmLabel: t("common.remove"),
    });
    if (ok) await act(n, () => wake.run(wakeSubject(t, "decommission", n), (c, op) => c.decommissionNode(n.node_id_hex, op)), "controller.nodes.removed");
  }

  // Any node can be dropped once the user confirmed it (0.31.0); offered
  // where the ordinary removal has little hope. Nothing bounds how long a
  // dead device counts as connecting again, so that is no reason against it.
  const forgettable = (n: ControllerNodeSummary) => controller.status?.capabilities.local_removal === true && isAway(n);

  /** Whether the device came back while the question stood, by the server or else by the list. */
  async function isBack(n: ControllerNodeSummary): Promise<boolean> {
    const now = (await client.controllerNode(n.node_id_hex).catch(() => null))?.node ?? controller.nodes.find((x) => x.node_id_hex === n.node_id_hex);
    return now !== undefined && !isAway(now);
  }

  async function forget(n: ControllerNodeSummary) {
    const withoutDevice = !n.decommission_unfinished;
    // What the list shows; a name of blanks cannot be typed.
    const name = nodeName(n).trim() || `0x${n.node_id_hex}`;
    const text = t("controller.nodes.forget_confirm_body", { name: nodeWithId(n) });
    const ok = await confirm({
      title: t(withoutDevice ? "controller.nodes.forget_local_confirm" : "controller.nodes.forget_confirm"),
      body: withCode(n, withoutDevice && n.connection === "reconnecting" ? `${t("controller.nodes.forget_local_reconnecting")} ${text}` : text),
      destructive: true,
      confirmLabel: t(withoutDevice ? "controller.nodes.forget_local" : "controller.nodes.forget"),
      ...(withoutDevice ? { typed: { text: name, label: t("controller.nodes.forget_local_typed", { name }) } } : {}),
    });
    if (!ok) return;
    if (withoutDevice && (await isBack(n))) {
      toast.info(t("controller.nodes.forget_local_back", { name: nodeWithId(n) }));
      return controller.loadNodes();
    }
    await act(n, () => client.forgetNode(n.node_id_hex, withoutDevice ? { withoutDevice } : undefined), "controller.nodes.forgotten");
  }

  const columns: DataColumn<ControllerNodeSummary>[] = $derived([
    { key: "name", label: t("controller.nodes.col_name"), sortable: true, title: true, get: (n) => nodeName(n) },
    { key: "vendor", label: t("controller.nodes.col_vendor"), sortable: true, get: (n) => vendorLabel(n.vendor_name, n.vendor_id) },
    { key: "node_id", label: t("controller.nodes.col_node_id"), sortable: true, get: (n) => `${n.node_id_hex} ${nodeIdDecimal(n.node_id_hex)}` },
    { key: "connection", label: t("controller.nodes.col_connection"), sortable: true, get: (n) => (n.asleep ? "asleep" : n.connection) },
    { key: "addresses", label: t("controller.nodes.col_addresses"), get: (n) => n.addresses.join(" ") },
    { key: "action", label: "", align: "right", cellClass: "reflow-actions" },
  ]);
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if controller.adminDenied}
  <DeniedState />
{:else}
<div class="space-y-4">
  <Tabs items={tabItems} {active} onSelect={(k) => (chosen = isTab(k) ? k : "list")} ariaLabel={t("controller.nodes.tabs")} />
  {#if active === "network"}
    <Network {follow} />
  {:else if active === "links"}
    <Links />
  {:else}
    <div class="flex flex-wrap items-center gap-3">
      <Select class="w-auto" ariaLabel={t("controller.nodes.filter_connection")} value={connection} onValueChange={(v) => (connection = v as typeof connection)} options={connectionOptions} />
      <Select class="w-auto" ariaLabel={t("controller.nodes.filter_vendor")} value={vendor} onValueChange={(v) => (vendor = v as typeof vendor)} options={vendorOptions} />
      <Select class="w-auto" ariaLabel={t("controller.nodes.filter_icd")} value={icd} onValueChange={(v) => (icd = v as typeof icd)} options={icdOptions} />
      <a href={routes.controllerCommission} class="ml-auto text-sm font-medium text-[var(--fui-primary-text)] hover:underline">{t("controller.nodes.commission")}</a>
    </div>
    {#if renaming}
      {#key renaming.node_id_hex}
        <RenameNode
          scope="controller/nodes"
          node={renaming}
          onDone={(_, written) => {
            if (renaming?.node_id_hex === written) renaming = null;
            void controller.loadNodes();
          }}
          onCancel={() => (renaming = null)}
        />
      {/key}
    {/if}
    {#if controller.nodesLoading && controller.nodes.length === 0}
      <LoadingState message={t("common.loading")} />
    {:else if controller.nodesError}
      <ErrorState message={controller.nodesError} onRetry={() => void controller.loadNodes()} />
    {:else}
      <Card class="p-4">
        <DataTable
          {rows}
          {columns}
          rowKey={(n) => n.node_id_hex}
          persistKey="controller-nodes"
          search
          bind:query
          searchText={bridgedText}
          searchPlaceholder={t("common.search")}
          emptyMessage={t("controller.nodes.empty")}
          initialSort={{ key: "name", asc: true }}
          onRowClick={open}
        >
          {#snippet cell(n, col)}
            {#if col.key === "name"}
              <span class="inline-flex flex-wrap items-center gap-1 text-[var(--ha-primary-text-color)]">
                {nodeName(n)}
                {#if n.link_source}<Badge variant={n.link_source === "capable" ? "default" : "muted"} title={named(t, `controller.links.badge.${n.link_source}_hint`, "")}>{named(t, `controller.links.badge.${n.link_source}`, n.link_source)}</Badge>{/if}
                {#if n.icd}<Badge variant="muted">{t("controller.nodes.icd")}</Badge>{/if}
                {#if n.disabled}<Badge variant="warning">{t("controller.nodes.disabled")}</Badge>{/if}
                {#if n.decommission_unfinished}<Badge variant="warning" title={t("controller.nodes.unfinished_hint")}>{t("controller.nodes.unfinished")}</Badge>{/if}
              </span>
              {#each bridgedMatches(n) as b, i (i)}
                <a
                  class="block text-xs text-[var(--fui-primary-text)] hover:underline"
                  href={`${routes.controllerNode}${n.node_id_hex}?tab=inventory&endpoint=${b.endpoint}`}
                  data-testid={`bridged-match-${b.endpoint}`}
                >
                  {t("controller.nodes.bridged_match", { number: b.endpoint })}{b.serial_number ? ` · ${b.serial_number}` : ""}{b.node_label ? ` · ${b.node_label}` : ""}
                </a>
              {/each}
            {:else if col.key === "vendor"}
              <span class="text-[var(--ha-secondary-text-color)]">{vendorLabel(n.vendor_name, n.vendor_id)}</span>
            {:else if col.key === "node_id"}
              <span class="font-mono text-xs text-[var(--ha-secondary-text-color)]">0x{n.node_id_hex} <span data-testid="node-id-decimal">({nodeIdDecimal(n.node_id_hex)})</span></span>
            {:else if col.key === "connection"}
              <span class="inline-flex flex-wrap items-center gap-1">
                <Badge variant={connectionVariant(n)}>{connectionLabel(t, n)}</Badge>
                {#if n.subscription_active}<Badge variant="default">{t("controller.nodes.subscribed")}</Badge>{/if}
              </span>
            {:else if col.key === "addresses"}
              <span class="font-mono text-xs text-[var(--ha-secondary-text-color)]">{n.addresses.join(", ")}</span>
            {:else if col.key === "action"}
              <span class="inline-flex flex-wrap justify-end gap-1">
                {#if n.decommission_unfinished}
                  <!-- The controller does not connect to the node: nothing that reads or writes it. -->
                  <Button size="sm" variant="ghost" disabled={busy.has(n.node_id_hex)} onclick={() => void act(n, () => client.keepNode(n.node_id_hex), "controller.nodes.kept")}>
                    {t("controller.nodes.keep")}
                  </Button>
                  <Button size="sm" variant="ghost" class="text-[var(--fui-error-text)]" disabled={busy.has(n.node_id_hex)} onclick={() => void forget(n)}>
                    {t("controller.nodes.forget")}
                  </Button>
                {:else}
                  <Button size="sm" variant="ghost" disabled={busy.has(n.node_id_hex)} onclick={() => (renaming = n)} data-testid="node-rename">
                    {t("controller.rename.action")}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy.has(n.node_id_hex)} onclick={() => void act(n, () => wake.run(wakeSubject(t, "interview", n), (c, op) => c.interviewNode(n.node_id_hex, op)), "controller.nodes.interviewed")}>
                    {t("controller.nodes.interview")}
                  </Button>
                  <a class="inline-flex items-center px-2 text-sm text-[var(--fui-primary-text)] hover:underline" href={`${routes.controllerNode}${n.node_id_hex}?tab=window`}>{t("controller.nodes.window")}</a>
                  {#if n.disabled}
                    <Button size="sm" variant="ghost" disabled={busy.has(n.node_id_hex)} onclick={() => void act(n, () => client.enableNode(n.node_id_hex), "controller.nodes.enabled")}>
                      {t("controller.nodes.enable")}
                    </Button>
                  {:else}
                    <Button size="sm" variant="ghost" disabled={busy.has(n.node_id_hex)} onclick={() => void act(n, () => client.disableNode(n.node_id_hex), "controller.nodes.disabled_done")}>
                      {t("controller.nodes.disable")}
                    </Button>
                  {/if}
                  {#if forgettable(n)}
                    <Button size="sm" variant="ghost" class="text-[var(--fui-error-text)]" title={t("controller.nodes.forget_local_hint")} disabled={busy.has(n.node_id_hex)} onclick={() => void forget(n)}>
                      {t("controller.nodes.forget_local")}
                    </Button>
                  {/if}
                {/if}
                <Button size="sm" variant="ghost" class="text-[var(--fui-error-text)]" disabled={busy.has(n.node_id_hex)} onclick={() => void decommission(n)}>
                  {t("common.remove")}
                </Button>
              </span>
            {/if}
          {/snippet}
        </DataTable>
      </Card>
    {/if}
  {/if}
</div>
{/if}
