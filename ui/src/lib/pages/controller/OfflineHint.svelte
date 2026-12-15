<!-- The offline hint on a node's page (contract 0.24.0): while the node is
     not connected and the controller kept a reachability report of it,
     the newest report's diagnosis, opened on a click with its guided
     steps and the actions on it, and a fresh diagnosis on demand. Nothing
     shows for a connected node, or on a host that keeps no reports. -->
<script lang="ts">
  import type { ConnectionState, DiagnosticReport, DiagnosticReportSummary } from "../../api/client";
  import { useFabricUI } from "../../context";
  import { errorText } from "../../store.svelte";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import { formatDate } from "../../kit/dates";
  import ReportActions from "../reports/ReportActions.svelte";
  import ReportView from "../reports/ReportView.svelte";
  import { summaryText } from "../reports/report";

  let { nodeId, connection }: { nodeId: string; connection: ConnectionState } = $props();

  const { t, toast, client, controller } = useFabricUI();

  let latest = $state<DiagnosticReportSummary | null>(null);
  let open = $state<DiagnosticReport | null>(null);
  let busy = $state(false);

  const served = $derived(controller.status?.capabilities.diagnostic_reports === true);
  const offline = $derived(connection !== "connected");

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

  // The node, the connection or a kept report moved: read again.
  $effect(() => {
    void controller.reportEpoch;
    void nodeId;
    if (served && offline) void load();
  });

  async function toggle() {
    if (open) {
      open = null;
      return;
    }
    if (!latest) return;
    busy = true;
    try {
      open = await client.controllerDiagnosticReport(latest.id, "full");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      busy = false;
    }
  }

  async function diagnose() {
    busy = true;
    try {
      open = await client.diagnoseController({ kind: "reachability", node_id_hex: nodeId });
      void load();
    } catch (err) {
      toast.error(errorText(err));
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
