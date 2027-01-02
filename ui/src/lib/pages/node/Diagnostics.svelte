<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- Diagnostics: discovery (the live DNS-SD advertisement and its
     findings), the connected controllers and the session-id occupancy,
     ecosystem compatibility, and the recent events. Ported from openccu-loom
     assets/ui/src/routes/matter/MatterDiagnostics.svelte:1-352 at b40b289a;
     the endpoint inspector moved to the Endpoints page. A burst of the
     stream's diagnostic_event reloads it in place (contract 0.5.0); the
     Refresh button stays. An admin asks the node to announce its DNS-SD
     records now (POST /node/mdns/reannounce), and the session parameters
     the node reports to every peer sit collapsed under the sessions
     (contract 0.7.0). Under it the node's diagnostic reports (contract
     0.24.0): every kept report, newest first, and the diagnoses an admin
     runs on demand — the start, the composition, a fabric's reachability,
     an endpoint's commands, the node's own update — each opening the
     report it cut — and the host's own kinds its report source cuts
     (contract 0.25.0). While the node is pending (contract 0.26.0) there is
     no node to read: the page names the reason and shows the reports the
     host keeps for it (a failed start's, say), with the host's own kinds
     as the only diagnoses; report opens one report (a link to it). -->
<script lang="ts">
  import DeniedState from "../../kit/DeniedState.svelte";
  import { onMount, untrack } from "svelte";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import type { Compatibility, DiagnosticEvent, Mdns, Occupancy, Session, SessionParameters } from "../../api/client";
  import type { DataColumn } from "../../kit/data-table";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import DataTable from "../../kit/DataTable.svelte";
  import EmptyState from "../../kit/EmptyState.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import { formatDate } from "../../kit/dates";
  import Input from "../../kit/Input.svelte";
  import Select from "../../kit/Select.svelte";
  import ReportsCard from "../reports/ReportsCard.svelte";
  import { runChoices } from "../reports/report";
  import type { DiagnoseRequest, DiagnosticReportSummary } from "../../api/client";
  import { named } from "../../i18n";
  import { inOrder } from "../../reads";
  import { elapsed, followEpoch, minutes } from "../follow.svelte";

  let { report }: { report?: string } = $props();

  const { t, toast, client, node } = useFabricUI();
  // A pending node (0.23.0) has nothing to read but the host's reports
  // (0.26.0).
  const pending = $derived(node.status?.state === "pending");
  const isAdmin = $derived(node.isAdmin);

  // The on-demand diagnosis: its kind and what that kind needs — a fabric
  // for reachability, an endpoint for the commands; a host's own kind
  // (contract 0.25.0) takes nothing.
  let diagnoseKind = $state<string>("reachability");
  let diagnoseFabric = $state("");
  let diagnoseEndpoint = $state("");
  const ownKinds = $derived([
    { value: "reachability", label: t("report.run.reachability") },
    { value: "command", label: t("report.run.command") },
    { value: "composition", label: t("report.run.composition") },
    { value: "update", label: t("report.run.own_update") },
    { value: "startup", label: t("report.run.startup") },
  ]);
  const fabricOptions = $derived(
    node.fabrics.map((f) => ({ value: String(f.fabric_index), label: `#${f.fabric_index} · ${f.label || f.vendor_name || `0x${f.vendor_id.toString(16)}`}` })),
  );
  const endpointValue = $derived(/^\d{1,5}$/.test(diagnoseEndpoint.trim()) && Number(diagnoseEndpoint) <= 65534 ? Number(diagnoseEndpoint) : null);
  // The request of kind, or null while what the kind needs is missing.
  function requestFor(kind: string): DiagnoseRequest | null {
    if (kind === "reachability") return diagnoseFabric ? { kind: "reachability", fabric_index: Number(diagnoseFabric) } : null;
    if (kind === "command") return endpointValue === null ? null : { kind: "command", endpoint: endpointValue };
    return { kind };
  }
  // A report's peer: its fabric, its endpoint or the requestor of an update.
  function reportPeer(s: DiagnosticReportSummary): string {
    if (s.node_id_hex) return `0x${s.node_id_hex}`;
    if (s.endpoint !== undefined) return t("report.peer_endpoint", { endpoint: s.endpoint });
    if (s.fabric_index !== undefined) return t("report.peer_fabric", { fabric: s.fabric_index });
    return "";
  }
  // The contract gives the ecosystem no enum: one the catalogue does not
  // name shows as written.
  function ecosystemName(eco: string): string {
    const k = `node.diag.ecosystem.${eco}`;
    const s = t(k);
    return s === k ? eco : s;
  }

  let loading = $state(true);
  let error = $state<string | null>(null);
  let sessions = $state.raw<Session[]>([]);
  // When the sessions were read: their ages count on from there.
  let readAt = $state(0);
  let occupancy = $state<Occupancy | null>(null);
  let parameters = $state<SessionParameters | null>(null);
  let announcing = $state(false);
  let mdns = $state<Mdns | null>(null);
  let compat = $state<Compatibility | null>(null);
  let events = $state<DiagnosticEvent[]>([]);

  const reads = inOrder();
  let shown = false;

  // A quiet load keeps what the page shows until the answer is there, and
  // also when it fails: the stream's reloads must not blank the page.
  async function load(quiet = false) {
    const turn = reads.next();
    if (node.status?.state === "pending") {
      loading = false;
      return;
    }
    if (!quiet) loading = true;
    try {
      const [s, m, c, ev] = await Promise.all([client.sessions(), client.mdns(), client.compatibility(), client.events()]);
      if (!turn.take()) return;
      error = null;
      shown = true;
      readAt = clock.now = Date.now();
      sessions = s.sessions;
      occupancy = s.occupancy;
      parameters = s.parameters ?? null;
      mdns = m;
      compat = c;
      events = ev.events;
    } catch (err) {
      if (turn.newest && !(quiet && shown)) error = problemText(t, err);
    } finally {
      if (turn.newest) loading = false;
    }
  }

  onMount(() => void load());

  // The node started: read it. The first run only records the state.
  let wasPending = untrack(() => pending);
  $effect(() => {
    const p = pending;
    if (p === wasPending) return;
    wasPending = p;
    if (!p) void load();
  });

  async function reannounce() {
    announcing = true;
    try {
      await client.reannounce();
      toast.success(t("node.diag.reannounced"));
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      announcing = false;
    }
  }

  // The session parameters as label and value; a zero is "not stated", the
  // peer falls back to the specification's default.
  const parameterRows = $derived(
    parameters
      ? [
          [t("node.diag.params.idle"), `${parameters.idle_interval_ms} ms`],
          [t("node.diag.params.active"), `${parameters.active_interval_ms} ms`],
          [t("node.diag.params.threshold"), `${parameters.active_threshold_ms} ms`],
          [t("node.diag.params.data_model"), String(parameters.data_model_revision)],
          [t("node.diag.params.interaction_model"), String(parameters.interaction_model_revision)],
          [t("node.diag.params.specification"), `0x${parameters.specification_version_hex}`],
          [t("node.diag.params.max_paths"), String(parameters.max_paths_per_invoke)],
          [
            t("node.diag.params.tcp"),
            parameters.tcp ? t("node.diag.params.tcp_yes", { size: parameters.max_tcp_message_size ?? 0 }) : t("node.diag.params.tcp_no"),
          ],
        ]
      : [],
  );

  followEpoch(
    () => node.diagnosticEpoch,
    () => load(true),
  );
  const clock = minutes(() => load(true));
  const ageOf = (s: Session) => s.peer_idle_seconds + elapsed(readAt, clock.now);

  function age(seconds: number): string {
    if (seconds < 60) return t("node.diag.age_seconds", { n: seconds });
    if (seconds < 3600) return t("node.diag.age_minutes", { n: Math.floor(seconds / 60) });
    return t("node.diag.age_hours", { n: Math.floor(seconds / 3600) });
  }

  // A controller that stopped talking leaves its session open, so the
  // peer-side age separates a live controller from a departed one; under
  // five minutes is ordinary quiet (loom MatterDiagnostics.svelte:64-72).
  function peerVariant(seconds: number): "success" | "warning" | "danger" {
    if (seconds < 300) return "success";
    if (seconds < 1800) return "warning";
    return "danger";
  }

  const errorFindings = $derived((mdns?.findings ?? []).filter((f) => f.severity === "error"));
  const warningFindings = $derived((mdns?.findings ?? []).filter((f) => f.severity === "warning"));

  const sessionColumns: DataColumn<Session>[] = $derived([
    { key: "session_id", label: t("node.diag.col_session"), sortable: true, numeric: true, align: "left", get: (s) => s.session_id },
    { key: "fabric_index", label: t("node.diag.col_fabric"), sortable: true, numeric: true, get: (s) => s.fabric_index },
    // Sorted on the seconds, not the rendered age.
    { key: "peer_idle", label: t("node.diag.col_peer_idle"), sortable: true, get: (s) => s.peer_idle_seconds },
    { key: "subscriptions", label: t("node.diag.col_subscriptions"), sortable: true, numeric: true, get: (s) => s.subscriptions },
  ]);

  const eventClass = (sev: string) =>
    sev === "error"
      ? "bg-[color-mix(in_srgb,var(--ha-error-color)_15%,transparent)] text-[var(--fui-error-text)]"
      : sev === "warning"
        ? "bg-[color-mix(in_srgb,var(--ha-warning-color)_15%,transparent)] text-[var(--fui-warning-text)]"
        : "bg-[var(--ha-secondary-background-color)] text-[var(--ha-secondary-text-color)]";
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if node.adminDenied}
  <DeniedState />
{:else}
{#snippet sessionCell(s: Session, col: DataColumn<Session>)}
  {#if col.key === "session_id"}
    {s.session_id}
    {#if s.is_pase}<Badge variant="muted">{t("node.diag.pase")}</Badge>{/if}
  {:else if col.key === "fabric_index"}
    {s.fabric_index}
  {:else if col.key === "peer_idle"}
    <Badge variant={peerVariant(ageOf(s))}>{age(ageOf(s))}</Badge>
  {:else if col.key === "subscriptions"}
    {s.subscriptions}
    {#if s.subscriptions === 0 && !s.is_pase}
      <span class="ml-2 text-xs text-[var(--fui-warning-text)]">{t("node.diag.no_subscriptions")}</span>
    {/if}
  {/if}
{/snippet}

<div class="space-y-6">
  <div class="flex items-center justify-between">
    <h2 class="text-lg font-semibold text-[var(--ha-primary-text-color)]">{t("node.diag.title")}</h2>
    {#if !pending}
      <Button variant="outline" onclick={() => void load()} disabled={loading}>{t("common.refresh")}</Button>
    {/if}
  </div>

  {#if pending}
    <Card class="p-4" data-testid="node-diag-pending">
      <Badge variant="warning">{t("node.status.pending")}</Badge>
      <p class="mt-2 text-sm text-[var(--ha-primary-text-color)]">{node.status?.pending_reason || t("node.status.pending_hint")}</p>
      <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">{t("node.diag.pending")}</p>
    </Card>
  {:else if loading}
    <LoadingState />
  {:else if error}
    <ErrorState message={error} onRetry={() => void load()} />
  {:else}
    <Card class="p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("node.diag.discovery")}</h3>
        {#if isAdmin}
          <Button size="sm" variant="outline" disabled={announcing} onclick={() => void reannounce()} data-testid="node-reannounce">
            {t("node.diag.reannounce")}
          </Button>
        {/if}
      </div>
      {#if !mdns?.advertising}
        <p class="mt-2 text-sm text-[var(--ha-secondary-text-color)]">{t("node.diag.not_advertising")}</p>
      {:else}
        {#if errorFindings.length === 0 && warningFindings.length === 0}
          <p class="mt-2 text-sm text-[var(--fui-success-text)]">{t("node.diag.discovery_ok")}</p>
        {/if}
        <ul class="mt-2 space-y-2">
          {#each [...errorFindings, ...warningFindings] as finding, i (i)}
            <li class="flex flex-wrap items-start gap-2 text-sm">
              <Badge variant={finding.severity === "error" ? "danger" : "warning"}>{named(t, `node.diag.severity.${finding.severity}`, finding.severity)}</Badge>
              <span class="min-w-[16rem] flex-1 text-[var(--ha-primary-text-color)]">{finding.message}</span>
            </li>
          {/each}
        </ul>
        <div class="mt-3 space-y-1 text-xs text-[var(--ha-secondary-text-color)]">
          {#each mdns.services as svc, i (i)}
            <div>
              <span class="font-mono">{svc.service_type}</span>
              · {t("node.diag.port")}&nbsp;{svc.port} · {svc.addresses.join(", ")}
              {#if svc.subtypes.length > 0}· {svc.subtypes.join(" ")}{/if}
            </div>
          {/each}
        </div>
      {/if}
    </Card>

    <Card class="p-4">
      <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("node.diag.sessions")}</h3>
      <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">{t("node.diag.sessions_hint")}</p>
      <!-- An id staked by a handshake that never completed holds its slot
           and appears in no row below; this line makes a filling table visible. -->
      {#if occupancy}
        <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]" data-testid="occupancy">
          {t("node.diag.sessions_occupancy", { live: occupancy.live, reserved: occupancy.reserved, free: occupancy.free, capacity: occupancy.capacity })}
        </p>
      {/if}
      <div class="mt-3">
        <DataTable
          rows={sessions}
          columns={sessionColumns}
          rowKey={(s) => String(s.session_id)}
          cell={sessionCell}
          persistKey="node-sessions"
          initialSort={{ key: "session_id", asc: true }}
          emptyMessage={t("node.diag.no_sessions")}
        />
      </div>
      {#if parameters}
        <details class="mt-3 text-sm" data-testid="session-parameters">
          <summary class="cursor-pointer text-[var(--ha-secondary-text-color)]">{t("node.diag.params.title")}</summary>
          <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">{t("node.diag.params.hint")}</p>
          <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            {#each parameterRows as [label, value], i (i)}
              <dt class="text-[var(--ha-secondary-text-color)]">{label}</dt>
              <dd class="font-mono text-[var(--ha-primary-text-color)]">{value}</dd>
            {/each}
          </dl>
        </details>
      {/if}
    </Card>

    {#if compat}
      <Card class="p-4">
        <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("node.diag.compatibility")}</h3>
        <div class="mt-2 flex flex-wrap gap-2">
          {#each compat.ecosystems as eco, ei (ei)}
            <Badge variant="muted">{ecosystemName(eco.ecosystem)}</Badge>
          {/each}
        </div>
        {#if compat.findings.length === 0}
          <p class="mt-3 text-sm text-[var(--fui-success-text)]">{t("node.diag.compat_ok")}</p>
        {:else}
          <ul class="mt-3 space-y-2">
            {#each compat.findings as finding, i (i)}
              <li class="flex flex-wrap items-start gap-2 text-sm">
                <Badge variant="warning">{ecosystemName(finding.ecosystem)}</Badge>
                <span class="min-w-[16rem] flex-1 text-[var(--ha-primary-text-color)]">{finding.message}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </Card>
    {/if}

    <!-- Inside the loaded branch: "nothing recorded" is a claim about the
         node and must not be printed under a failed fetch. -->
    <Card class="p-4">
      <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("node.diag.events")}</h3>
      <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">{t("node.diag.events_hint")}</p>
      {#if events.length === 0}
        <EmptyState class="mt-3" message={t("node.diag.events_empty")} />
      {:else}
        <ul class="mt-3 space-y-2">
          <!-- Keyed by position: two events can share second and message. -->
          {#each events as event, i (i)}
            <li class="flex gap-3 text-sm" data-testid="event">
              <span class="shrink-0 font-mono text-xs text-[var(--ha-secondary-text-color)]">{formatDate(t, event.at, "time")}</span>
              <span class="shrink-0 rounded px-1.5 py-0.5 text-xs {eventClass(event.severity)}">{named(t, `node.diag.kind_${event.kind}`, event.kind)}</span>
              <span class="text-[var(--ha-primary-text-color)]">{event.message}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </Card>
  {/if}

  <!-- The reports are an admin's (0.24.0); the page already shows a notice without admin rights. -->
  <ReportsCard
    list={(kind) => client.diagnosticReports({ kind })}
    get={(id) => client.diagnosticReport(id, "full")}
    file={(id, v, f) => client.diagnosticReportFile(id, v, f)}
    epoch={node.reportEpoch}
    issueTemplate={node.status?.issue_url}
    peer={reportPeer}
    initial={report}
  >
    {#snippet runs(run, busy, hostKinds)}
      <!-- A pending node cuts none of go-fabric's kinds: only the host's own remain (0.26.0). -->
      {const choices = $derived(runChoices(t, pending ? [] : ownKinds, hostKinds))}
      {#if choices.length > 0}
        {const kind = $derived(choices.some((c) => c.value === diagnoseKind) ? diagnoseKind : choices[0].value)}
        {const request = $derived(requestFor(kind))}
        <form
          class="flex flex-wrap items-center gap-3"
          onsubmit={(e) => {
            e.preventDefault();
            if (request) void run(() => client.diagnose(request));
          }}
        >
          <Select class="w-auto" ariaLabel={t("report.run.kind")} value={kind} onValueChange={(v) => (diagnoseKind = v)} options={choices} />
          {#if kind === "reachability"}
            <Select class="w-auto" ariaLabel={t("report.run.fabric")} placeholder={t("report.run.fabric")} value={diagnoseFabric} onValueChange={(v) => (diagnoseFabric = v)} options={fabricOptions} />
          {:else if kind === "command"}
            <Input class="w-28 font-mono" inputmode="numeric" autocomplete="off" aria-label={t("report.run.endpoint")} placeholder={t("report.run.endpoint")} bind:value={diagnoseEndpoint} />
          {/if}
          <Button type="submit" size="sm" disabled={busy || !request} data-testid="report-run">
            {busy ? t("report.run.running") : t("report.run.start")}
          </Button>
        </form>
      {/if}
    {/snippet}
  </ReportsCard>
</div>
{/if}
