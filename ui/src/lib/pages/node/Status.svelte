<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The node's status: whether it runs, listens, is healthy and
     advertised, its counts and the commissioning window. Ported from the
     status card of openccu-loom assets/ui/src/routes/matter/Matter.svelte:47-100
     at b40b289a, without the tabs (the shell or the host navigates). The
     host's configuration warnings come first, in their own card. An open
     window counts down from the deadline the status reports. Below the
     counts, the policies the node's surface is composed under: its level
     and where it comes from, the controller profiles, the extensions, and
     the counts that are not zero. A node of the host's registry gets its
     own card below: rename, delete and the ecosystem hint for several
     nodes (NodeManage, contract 0.6.0); every node the host describes
     shows its configuration, read-only, above it (NodeConfig). A node
     whose attestation files did not load says so first (go-fabric
     Node.AttestationError: it refuses every commissioning), and the boot
     reason the node was built with is named under the counts (contract
     0.7.0; the labels are the GeneralDiagnostics BootReasonEnum's). The
     host's own counters follow its warnings, in a small table of code,
     value and the host's message (HostCounters, contract 0.8.0), and an
     administrator sees the host's secrets under them, each hidden until
     revealed, with a copy button (HostSecrets, contract 0.17.0). A node
     the host has not started yet (state pending, contract 0.23.0) shows
     the host's reason and since when — with a link to the report that
     explains it when the host names one (pending_report, 0.26.0) — and
     nothing of the node; the store
     reads the status again when the node stream ends at the start, so
     the page turns to the running node without a reload. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { useFabricUI } from "../../context";
  import { windowSecondsLeft } from "../../countdown";
  import { formatDate } from "../../kit/dates";
  import Badge from "../../kit/Badge.svelte";
  import Card from "../../kit/Card.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import HostCounters from "./HostCounters.svelte";
  import HostSecrets from "./HostSecrets.svelte";
  import HostWarnings from "./HostWarnings.svelte";
  import NodeConfig from "./NodeConfig.svelte";
  import NodeManage from "./NodeManage.svelte";
  import { levelOrigin } from "./surface";
  import { named } from "../../i18n";

  const { t, node, routes } = useFabricUI();

  let now = $state(Date.now());

  onMount(() => {
    void node.loadStatus();
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });

  const s = $derived(node.status);
  // Seconds left in the open window, as the node counts them
  // (window_remaining_seconds, 0.10.0) or from its deadline; the duration
  // it was opened for when the server reports neither.
  const windowLeft = $derived(
    s?.commissioning_window_open
      ? (windowSecondsLeft(s, node.statusAt, now) ?? ((s.commissioning_window_duration_seconds ?? 0) > 0 ? s.commissioning_window_duration_seconds! : null))
      : null,
  );
</script>

{#if node.statusLoading && !s}
  <LoadingState message={t("common.loading")} />
{:else if node.statusError && !s}
  <ErrorState message={node.statusError} onRetry={() => void node.loadStatus()} />
{:else if s && !s.enabled}
  <HostWarnings warnings={s.warnings ?? []} />
  <HostCounters counters={s.counters ?? []} />
  <HostSecrets secrets={s.host_secrets ?? []} />
  <Card class="p-4">
    <p class="text-sm font-medium text-[var(--ha-secondary-text-color)]">{t("node.status.disabled")}</p>
  </Card>
{:else if s && s.state === "pending"}
  <HostWarnings warnings={s.warnings ?? []} />
  <HostCounters counters={s.counters ?? []} />
  <HostSecrets secrets={s.host_secrets ?? []} />
  <Card class="p-4" data-testid="node-pending">
    <div class="flex flex-wrap items-center gap-2">
      <Badge variant="warning">{t("node.status.pending")}</Badge>
      {#if s.pending_since}
        <span class="text-sm text-[var(--ha-secondary-text-color)]" data-testid="node-pending-since">
          {t("node.status.pending_since", { since: formatDate(t, s.pending_since) })}
        </span>
      {/if}
    </div>
    <p class="mt-2 text-sm text-[var(--ha-primary-text-color)]" data-testid="node-pending-reason">
      {s.pending_reason || t("node.status.pending_hint")}
    </p>
    {#if s.pending_report}
      <!-- The report that explains the state (0.26.0), on the diagnostics page. -->
      <a class="mt-2 inline-block text-sm font-medium text-[var(--fui-primary-text)] hover:underline" href={`${routes.diagnostics}?report=${encodeURIComponent(s.pending_report)}`} data-testid="node-pending-report">
        {t("node.status.pending_report")}
      </a>
    {/if}
  </Card>
{:else if s}
  <HostWarnings warnings={s.warnings ?? []} />
  <HostCounters counters={s.counters ?? []} />
  <HostSecrets secrets={s.host_secrets ?? []} />
  <Card class="p-4" data-testid="node-status">
    {#if s.attestation_error}
      <div class="mb-3 flex flex-wrap items-start gap-2" data-testid="node-attestation">
        <Badge variant="danger">{t("node.status.attestation")}</Badge>
        <span class="min-w-[16rem] flex-1 text-sm text-[var(--ha-primary-text-color)]">
          {t("node.status.attestation_hint")}
          <span class="mt-1 block font-mono text-xs text-[var(--ha-secondary-text-color)]">{s.attestation_error}</span>
        </span>
      </div>
    {/if}
    <div class="flex flex-wrap items-center gap-4">
      <span class="font-medium text-[var(--ha-primary-text-color)]">{t("node.status.enabled")}</span>
      <Badge variant={s.listening ? "success" : "muted"}>
        {s.listening ? t("node.status.listening") : t("node.status.not_listening")}
      </Badge>
      {#if s.healthy !== undefined}
        <Badge variant={s.healthy ? "success" : "danger"} title={s.health_note}>
          {s.healthy ? t("node.status.healthy") : t("node.status.unhealthy")}
        </Badge>
      {/if}
      <span class="text-sm text-[var(--ha-secondary-text-color)]">{t("node.status.endpoints", { count: s.endpoint_count })}</span>
      <!-- fabric_count is absent when the fabric read failed (0.10.0). -->
      <span class="text-sm text-[var(--ha-secondary-text-color)]" data-testid="status-fabrics">
        {s.fabric_count !== undefined ? t("node.status.fabrics", { count: s.fabric_count }) : t("node.status.fabrics_unknown")}
      </span>
      {#if s.enabled_count !== undefined}
        <span class="text-sm text-[var(--ha-secondary-text-color)]">{t("node.status.exposed", { count: s.enabled_count })}</span>
      {/if}
      {#if s.advertising}
        <Badge variant="default">{t("node.status.advertising")}</Badge>
      {/if}
      {#if s.commissioning_window_open}
        <Badge variant="warning">
          {t("node.pair.window_open")}
          {#if windowLeft !== null}
            <span data-testid="window-left">({t("common.seconds_short", { n: windowLeft })})</span>
          {/if}
        </Badge>
      {/if}
    </div>
    {#if s.surface}
      {const sf = $derived(s.surface)}
      <div class="mt-3 flex flex-wrap items-center gap-2" data-testid="node-surface">
        <span class="text-sm text-[var(--ha-secondary-text-color)]">{t("node.status.surface")}</span>
        <Badge variant="default">{t("node.status.surface_level", { level: sf.level, origin: levelOrigin(t, sf.level_origin) })}</Badge>
        <Badge variant="muted">
          {sf.profiles.length > 0 ? t("node.status.surface_profiles", { profiles: sf.profiles.join(", ") }) : t("node.status.surface_no_profile")}
        </Badge>
        <Badge variant="muted">
          {sf.extensions.length > 0 ? t("node.status.surface_extensions", { extensions: sf.extensions.join(", ") }) : t("node.status.surface_no_extension")}
        </Badge>
        {#if sf.withheld_count > 0}
          <Badge variant="warning">{t("node.status.surface_withheld", { count: sf.withheld_count })}</Badge>
        {/if}
        {#if sf.warning_count > 0}
          <Badge variant="warning">{t("node.status.surface_warnings", { count: sf.warning_count })}</Badge>
        {/if}
        {#if sf.changed_count > 0}
          <Badge variant="default">{t("node.status.surface_changed", { count: sf.changed_count })}</Badge>
        {/if}
      </div>
    {/if}
    {#if s.listen_addr}
      <p class="mt-2 text-xs text-[var(--ha-secondary-text-color)]">{t("node.status.listen_addr", { addr: s.listen_addr })}</p>
    {/if}
    {#if s.boot_reason !== undefined}
      <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]" data-testid="node-boot-reason">
        {t("node.status.boot_reason", { reason: named(t, `node.status.boot_reason.${s.boot_reason}`, String(s.boot_reason)) })}
      </p>
    {/if}
  </Card>
{/if}
{#if s?.config}
  <NodeConfig config={s.config} />
{/if}
{#if s}
  <NodeManage />
{/if}
