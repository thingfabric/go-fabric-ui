<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- A node's record, properties and connection, and the ping (admin,
     contract 0.5.0): a Matter read of DataModelRevision, with its outcome
     per address and the sentence that says what was measured. -->
<script lang="ts">
  import { useFabricUI } from "../../../context";
  import { problemText } from "../../problem";
  import type { ControllerNodeDetail, PingResult } from "../../../api/client";
  import Badge from "../../../kit/Badge.svelte";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import { connectionLabel, connectionVariant, nodeIdDecimal, vendorLabel } from "../format";
  import { formatDate } from "../../../kit/dates";

  let { detail }: { detail: ControllerNodeDetail } = $props();
  const { t, toast, client } = useFabricUI();

  const n = $derived(detail.node);
  const r = $derived(detail.record);
  const p = $derived(detail.properties);

  const flags = $derived(
    (
      [
        ["supports_thread", p.supports_thread],
        ["supports_wifi", p.supports_wifi],
        ["supports_ethernet", p.supports_ethernet],
        ["mains_powered", p.mains_powered],
        ["battery_powered", p.battery_powered],
        ["intermittently_connected", p.intermittently_connected],
        ["thread_sleepy_end_device", p.thread_sleepy_end_device ?? false],
      ] as const
    ).filter(([, on]) => on).map(([k]) => k),
  );

  let pinging = $state(false);
  let ping = $state<PingResult | null>(null);
  async function runPing() {
    pinging = true;
    try {
      ping = await client.pingNode(n.node_id_hex);
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      pinging = false;
    }
  }

  // The setting, not the live subscription (auto_subscribe, 0.10.0); a server before it says only whether one is active.
  const autoSubscribe = $derived(n.auto_subscribe ?? n.subscription_active);

  let busy = $state(false);
  async function setAutoSubscribe(on: boolean) {
    busy = true;
    try {
      await client.setNodeAutoSubscribe(n.node_id_hex, on);
      toast.success(t("controller.overview.saved"));
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }
</script>

<div class="grid gap-4 md:grid-cols-2">
  <Card class="p-4" data-testid="node-overview">
    <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("controller.overview.node")}</h3>
    <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.node_id")}</dt><dd class="font-mono">0x{n.node_id_hex} <span class="text-[var(--ha-secondary-text-color)]" title={t("controller.overview.node_id_decimal")} data-testid="node-id-decimal">({nodeIdDecimal(n.node_id_hex)})</span></dd>
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.vendor")}</dt><dd>{vendorLabel(n.vendor_name, n.vendor_id)}</dd>
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.product")}</dt><dd>{n.product_name ?? ""}</dd>
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.software")}</dt><dd>{p.software_version ?? ""}</dd>
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.serial")}</dt><dd>{p.serial_number ?? ""}</dd>
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.connection")}</dt>
      <dd><Badge variant={connectionVariant(n)}>{connectionLabel(t, n)}</Badge>
        {#if n.subscription_active}<Badge>{t("controller.nodes.subscribed")}</Badge>{/if}
        {#if n.disabled}<Badge variant="warning">{t("controller.nodes.disabled")}</Badge>{/if}</dd>
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.addresses")}</dt><dd class="font-mono text-xs">{r.addresses.join(", ")}</dd>
      {#if r.operational_host}<dt class="text-[var(--ha-secondary-text-color)]" title={t("controller.overview.operational_host_hint")}>{t("controller.overview.operational_host")}</dt><dd class="font-mono text-xs" data-testid="node-operational-host">{r.operational_host}</dd>{/if}
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.fabric_index")}</dt><dd>{r.fabric_index_on_peer ?? "–"}</dd>
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.overview.commissioned_at")}</dt><dd>{r.commissioned_at ? formatDate(t, r.commissioned_at) : "–"}</dd>
    </dl>
    <div class="mt-3 flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={busy} onclick={() => void setAutoSubscribe(!autoSubscribe)}>
        {autoSubscribe ? t("controller.overview.unsubscribe") : t("controller.overview.subscribe")}
      </Button>
      <Button size="sm" variant="outline" disabled={pinging} onclick={() => void runPing()}>
        {pinging ? t("controller.ping.running") : t("controller.ping.button")}
      </Button>
    </div>
    {#if ping}
      <div class="mt-3 text-sm" data-testid="ping-result">
        <p class="text-[var(--ha-secondary-text-color)]">{ping.per_address ? t("controller.ping.method_per_address") : t("controller.ping.method_session")}</p>
        <p class="mt-1">
          {#if ping.asleep && !ping.reachable}
            <Badge variant="muted">{t("controller.asleep.badge")}</Badge>
          {:else}
            <Badge variant={ping.reachable ? "success" : "danger"}>{ping.reachable ? t("controller.ping.reachable") : t("controller.ping.unreachable")}</Badge>
          {/if}
          {#if ping.rtt_ms !== undefined}<span class="ml-2">{t("controller.ping.rtt", { ms: ping.rtt_ms })}</span>{/if}
          {#if ping.error && !ping.asleep}<span class="ml-2 text-[var(--fui-error-text)]">{ping.error}</span>{/if}
        </p>
        {#if ping.addresses.length > 0 && !(ping.asleep && !ping.reachable)}
          <ul class="mt-1 space-y-0.5 font-mono text-xs">
            {#each ping.addresses as a, i (i)}
              <li data-testid="ping-address">
                <Badge variant={a.reachable ? "success" : "danger"}>{a.reachable ? t("controller.ping.reachable") : t("controller.ping.unreachable")}</Badge>
                <span class="ml-1">{a.ip}</span>{#if a.rtt_ms !== undefined}&nbsp;· {t("controller.ping.rtt", { ms: a.rtt_ms })}{/if}{#if a.error}&nbsp;· <span class="text-[var(--fui-error-text)]" data-testid="ping-address-error">{a.error}</span>{/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
  </Card>
  <Card class="p-4">
    <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("controller.overview.properties")}</h3>
    <div class="flex flex-wrap gap-1">
      {#each flags as f (f)}<Badge variant="muted">{t(`controller.overview.flag.${f}`)}</Badge>{/each}
    </div>
    {#if p.idle_mode_duration_seconds}
      <p class="mt-2 text-sm text-[var(--ha-secondary-text-color)]">{t("controller.overview.idle_mode", { seconds: p.idle_mode_duration_seconds })}</p>
    {/if}
    {#if p.specification_version}
      <p class="mt-1 text-sm text-[var(--ha-secondary-text-color)]">{t("controller.overview.spec_version", { version: `0x${p.specification_version.toString(16).toUpperCase().padStart(8, "0")}` })}</p>
    {/if}
  </Card>
</div>
