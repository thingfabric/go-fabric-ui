<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The diagnostic reports of one family (contract 0.24.0), the same card on
     the node's and the controller's Diagnostics page: the kept reports of
     every kind, newest first, narrowed by kind; a report opened below the
     list with its diagnosis, findings and timeline and the actions on it;
     and the on-demand diagnoses, each of which opens the report it cut. A
     host that keeps no reports (the list answers 501) shows an empty
     state. The list reloads when the stream reports a kept report (the
     store's report epoch). The host's own kinds the source cuts on demand
     (the list's diagnose_kinds, contract 0.25.0) reach the family's form.
     A pending node without a host report source (503 node_pending,
     contract 0.26.0) shows a notice; with one, its reports as a running
     node's. initial opens one report when the card mounts (a link to it). -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount, untrack } from "svelte";
  import { ApiError, type DiagnosticReport, type DiagnosticReportList, type DiagnosticReportSummary, type ReportFile, type ReportFormat, type ReportVariant } from "../../api/client";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import type { DataColumn } from "../../kit/data-table";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import DataTable from "../../kit/DataTable.svelte";
  import EmptyState from "../../kit/EmptyState.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import Select from "../../kit/Select.svelte";
  import { formatDate } from "../../kit/dates";
  import ReportActions from "./ReportActions.svelte";
  import ReportView from "./ReportView.svelte";
  import { kindChoices, kindLabel, outcomeLabel, outcomeVariant, summaryText } from "./report";

  let {
    list,
    get,
    file,
    epoch,
    issueTemplate,
    peer,
    runs,
    initial,
  }: {
    /** The family's list, narrowed to kind ("" every kind). */
    list: (kind: string) => Promise<DiagnosticReportList>;
    /** One report as JSON, full: the page's own user reads it. */
    get: (id: string) => Promise<DiagnosticReport>;
    /** One report as a file. */
    file: (id: string, variant: ReportVariant, format: ReportFormat) => Promise<ReportFile>;
    /** The store's report epoch: the list reloads when it moves. */
    epoch: number;
    /** The host's issue URL template. */
    issueTemplate?: string;
    /** What the peer column shows for a report; empty for none. */
    peer: (s: DiagnosticReportSummary) => string;
    /**
     * The family's on-demand diagnoses: a form that calls run with the
     * report it cut; hostKinds are the host's own kinds the source cuts
     * (diagnose_kinds, 0.25.0).
     */
    runs?: Snippet<[(cut: () => Promise<DiagnosticReport>) => Promise<void>, boolean, string[]]>;
    /** The report opened when the card mounts (contract 0.26.0: the status's pending_report). */
    initial?: string;
  } = $props();

  const { t, toast } = useFabricUI();

  let loading = $state(true);
  let error = $state<string | null>(null);
  let notServed = $state(false);
  // pending: the node is pending and its host keeps no reports for it
  // (503 node_pending, contract 0.26.0).
  let pending = $state(false);
  let reports = $state<DiagnosticReportSummary[]>([]);
  let kind = $state("");
  // seen are the kinds outside go-fabric's that a list held: a host's
  // own (Options.NodeReports, ControllerSource.DiagnosticReports), which
  // the filter offers from then on.
  let seen = $state<string[]>([]);
  // hostKinds are the host's own kinds the source cuts on demand, as the
  // last list declared them.
  let hostKinds = $state<string[]>([]);
  let open = $state<DiagnosticReport | null>(null);
  let opening = $state(false);
  let running = $state(false);

  let seq = 0;
  async function load(quiet = false) {
    const mine = ++seq;
    if (!quiet) loading = true;
    error = null;
    try {
      const l = await list(kind);
      if (mine !== seq) return;
      reports = l.reports;
      hostKinds = l.diagnose_kinds ?? [];
      const fresh = l.reports.map((s) => s.kind).filter((k, i, all) => all.indexOf(k) === i && !seen.includes(k));
      if (fresh.length > 0) seen = [...seen, ...fresh];
      notServed = false;
      pending = false;
    } catch (err) {
      if (mine !== seq) return;
      if (err instanceof ApiError && err.status === 501) {
        notServed = true;
        hostKinds = [];
      } else if (err instanceof ApiError && err.problem?.code === "node_pending") {
        pending = true;
        hostKinds = [];
      }
      else error = problemText(t, err);
    } finally {
      if (mine === seq) loading = false;
    }
  }

  onMount(() => {
    void load();
    if (initial) void show(initial);
  });

  // The first run only records the epoch.
  let seenEpoch = untrack(() => epoch);
  $effect(() => {
    const e = epoch;
    if (e === seenEpoch) return;
    seenEpoch = e;
    void load(true);
  });

  // openSeq guards the report opened: of two clicks, or a click and a
  // diagnosis, the newer wins whichever answer comes last.
  let openSeq = 0;

  async function show(id: string) {
    const mine = ++openSeq;
    if (open?.id === id) {
      open = null;
      opening = false;
      return;
    }
    opening = true;
    try {
      const r = await get(id);
      if (mine === openSeq) open = r;
    } catch (err) {
      if (mine === openSeq) toast.error(problemText(t, err));
    } finally {
      if (mine === openSeq) opening = false;
    }
  }

  // A diagnosis's report opens at once; the list follows with the stream
  // or, without one, with this reload.
  async function run(cut: () => Promise<DiagnosticReport>) {
    const mine = ++openSeq;
    running = true;
    try {
      const r = await cut();
      if (mine === openSeq) open = r;
      void load(true);
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      running = false;
    }
  }

  const kindOptions = $derived([{ value: "", label: t("report.kind_all") }, ...kindChoices(seen).map((k) => ({ value: k, label: kindLabel(t, k) }))]);

  const columns: DataColumn<DiagnosticReportSummary>[] = $derived([
    { key: "start", label: t("report.col_time"), sortable: true, align: "left", get: (s) => s.start },
    { key: "kind", label: t("report.col_kind"), sortable: true, get: (s) => s.kind },
    { key: "outcome", label: t("report.col_outcome"), sortable: true, get: (s) => s.outcome },
    { key: "diagnosis", label: t("report.col_diagnosis"), get: (s) => s.code ?? "" },
    { key: "peer", label: t("report.col_peer"), get: (s) => peer(s) },
  ]);
</script>

<Card class="p-4" data-testid="reports-card">
  <div class="mb-3 flex flex-wrap items-center gap-3">
    <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("report.title")}</h3>
    {#if !notServed && !pending}
      <Select class="w-auto" ariaLabel={t("report.kind_filter")} value={kind} onValueChange={(v) => { kind = v; void load(); }} options={kindOptions} />
      <Button variant="outline" size="sm" onclick={() => void load()}>{t("common.refresh")}</Button>
    {/if}
  </div>
  {#if notServed}
    <EmptyState message={t("report.not_served")} description={t("report.not_served_hint")} />
  {:else if pending}
    <EmptyState message={t("report.pending")} />
  {:else}
    {#if runs}
      <div class="mb-3" data-testid="reports-runs">{@render runs(run, running, hostKinds)}</div>
    {/if}
    {#if loading}
      <LoadingState />
    {:else if error}
      <ErrorState message={error} onRetry={() => void load()} />
    {:else}
      <DataTable rows={reports} {columns} rowKey={(s) => s.id} emptyMessage={t("report.none")} onRowClick={(s) => void show(s.id)}>
        {#snippet cell(s, col)}
          {#if col.key === "start"}
            <span class="text-xs">{formatDate(t, s.start)}</span>
          {:else if col.key === "kind"}
            {kindLabel(t, s.kind)}
          {:else if col.key === "outcome"}
            <Badge variant={outcomeVariant(s.outcome)}>{outcomeLabel(t, s.outcome)}</Badge>
          {:else if col.key === "diagnosis"}
            <span class="text-[var(--ha-secondary-text-color)]">{summaryText(t, s)}</span>
          {:else if col.key === "peer"}
            <span class="font-mono text-xs">{peer(s)}</span>
          {/if}
        {/snippet}
      </DataTable>
    {/if}
    {#if opening}
      <LoadingState />
    {:else if open}
      <div class="mt-4 space-y-3 border-t border-[var(--ha-divider-color)] pt-4" data-testid="report-open">
        <ReportView report={open} />
        <ReportActions report={open} issueTemplate={issueTemplate} file={(v, f) => file(open!.id, v, f)} />
      </div>
    {/if}
  {/if}
</Card>
