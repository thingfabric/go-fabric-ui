<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The offline hint on a node's page (contract 0.24.0): while the node is
     not connected and the controller kept a reachability report of it,
     the newest report's diagnosis, opened on a click with its guided
     steps and the actions on it, and a fresh diagnosis on demand. Nothing
     shows for a connected node, for one asleep between its check-ins, or on a host that keeps no reports. -->
<script lang="ts">
  import { untrack } from "svelte";
  import type { ControllerNodeSummary, DiagnosticReport, DiagnosticReportSummary } from "../../api/client";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import { formatDate } from "../../kit/dates";
  import ReportActions from "../reports/ReportActions.svelte";
  import ReportView from "../reports/ReportView.svelte";
  import { isAway } from "./format";
  import { summaryText } from "../reports/report";

  let { nodeId, node }: { nodeId: string; node: Pick<ControllerNodeSummary, "connection" | "asleep"> } = $props();

  const { t, toast, client, controller } = useFabricUI();

  let latest = $state<DiagnosticReportSummary | null>(null);
  let open = $state<DiagnosticReport | null>(null);
  let busy = $state(false);

  const served = $derived(controller.status?.capabilities.diagnostic_reports === true);
  const offline = $derived(isAway(node));

  let seq = 0;
  async function load() {
    const mine = ++seq;
    try {
      const l = await client.controllerDiagnosticReports({ kind: "reachability", node: nodeId });
      if (mine === seq) latest = l.reports[0] ?? null;
    } catch {
      // A hint, not a page: a refusal shows nothing.
      if (mine === seq) latest = null;
    }
  }

  // Another node, or the node connected again: nothing of the report
  // shown stays, and an answer still on its way is dropped.
  let shownFor = untrack(() => nodeId);
  $effect(() => {
    const id = nodeId;
    const gone = !offline;
    untrack(() => {
      if (id !== shownFor || gone) {
        shownFor = id;
        seq++;
        openSeq++;
        open = null;
        latest = null;
      }
    });
  });

  // The node, the connection or a kept report moved: read again.
  $effect(() => {
    void controller.reportEpoch;
    void nodeId;
    if (served && offline) void load();
  });

  // openSeq guards the report opened: a newer open, another node or a
  // reconnect drops an older answer.
  let openSeq = 0;

  async function toggle() {
    if (open) {
      openSeq++;
      open = null;
      return;
    }
    if (!latest) return;
    const mine = ++openSeq;
    busy = true;
    try {
      const r = await client.controllerDiagnosticReport(latest.id, "full");
      if (mine === openSeq) open = r;
    } catch (err) {
      if (mine === openSeq) toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  async function diagnose() {
    const mine = ++openSeq;
    busy = true;
    try {
      const r = await client.diagnoseController({ kind: "reachability", node_id_hex: nodeId });
      if (mine === openSeq) open = r;
      void load();
    } catch (err) {
      if (mine === openSeq) toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }
</script>

{#if served && offline && latest}
  <Card class="p-3" data-testid="offline-hint">
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <Badge variant="warning">{t("report.offline")}</Badge>
      <span class="text-[var(--ha-primary-text-color)]">{summaryText(t, latest)}</span>
      <span class="text-xs text-[var(--ha-secondary-text-color)]">{formatDate(t, latest.start)}</span>
      <Button size="sm" variant="ghost" disabled={busy} onclick={() => void toggle()} data-testid="offline-hint-open">
        {open ? t("report.hide") : t("report.show")}
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onclick={() => void diagnose()} data-testid="offline-hint-diagnose">{t("report.diagnose_again")}</Button>
    </div>
    {#if open}
      <div class="mt-3 space-y-3">
        <ReportView report={open} compact />
        <ReportActions report={open} issueTemplate={controller.status?.issue_url} file={(v, f) => client.controllerDiagnosticReportFile(open!.id, v, f)} />
      </div>
    {/if}
  </Card>
{/if}
