<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- One diagnostic report (contract 0.24.0): the diagnosis — its sentence,
     who acts on it, the guided steps in order and the evidence —, the
     active probes' findings, the fabrics it concerns, the operation's
     timeline and the sections the host added (#141; a section's reference
     to the host's own report is shown as text: the page knows no host
     base to resolve its relative path against). The diagnosis is translated by its code and each step by
     its id where the catalogue has them, else go-fabric's English text is
     shown (report.ts). compact shows the diagnosis only: the pairing
     dialog's error panel. A report of another schema is not read as one. -->
<script lang="ts">
  import type { DiagnosticReport } from "../../api/client";
  import { useFabricUI } from "../../context";
  import Badge from "../../kit/Badge.svelte";
  import { formatDate } from "../../kit/dates";
  import {
    REPORT_SCHEMA,
    diagnosisText,
    durationText,
    hintText,
    kindLabel,
    outcomeLabel,
    outcomeVariant,
    responsibilityLabel,
    stepResultLabel,
  } from "./report";

  let { report, compact = false }: { report: DiagnosticReport; compact?: boolean } = $props();

  const { t } = useFabricUI();

  const known = $derived(report.schema === REPORT_SCHEMA);
  const d = $derived(report.diagnosis ?? {});
  const steps = $derived(report.steps ?? []);
  const findings = $derived(report.findings ?? []);
  const fabrics = $derived(report.fabrics ?? []);
  const sections = $derived(report.sections ?? []);

  const resultVariant = (r: string) => (r === "succeeded" ? "success" : r === "failed" ? "danger" : r === "running" ? "warning" : "muted");
</script>

<div class="space-y-3 text-sm" data-testid="report-view">
  {#if !known}
    <p class="text-[var(--fui-error-text)]" data-testid="report-schema">{t("report.schema_unknown", { schema: report.schema })}</p>
  {:else}
    <div class="flex flex-wrap items-center gap-2">
      <Badge variant={outcomeVariant(report.outcome)}>{outcomeLabel(t, report.outcome)}</Badge>
      <span class="font-medium text-[var(--ha-primary-text-color)]">{kindLabel(t, report.kind)}</span>
      <span class="text-xs text-[var(--ha-secondary-text-color)]">{formatDate(t, report.start)}</span>
      <span class="font-mono text-xs text-[var(--ha-secondary-text-color)]">{report.id}</span>
    </div>

    {#if d.code || d.summary}
      <div class="space-y-2" data-testid="report-diagnosis">
        <p class="text-[var(--ha-primary-text-color)]">
          {diagnosisText(t, d)}
          {#if d.likely}<Badge variant="muted">{t("report.likely")}</Badge>{/if}
        </p>
        <p class="flex flex-wrap items-center gap-2 text-xs text-[var(--ha-secondary-text-color)]">
          {#if d.responsibility}
            <span>{t("report.responsibility")}:</span>
            <Badge>{responsibilityLabel(t, d.responsibility)}</Badge>
            {#if d.shared}<Badge variant="muted">{responsibilityLabel(t, d.shared)}</Badge>{/if}
          {/if}
          {#if d.code}<span class="font-mono">{d.code}</span>{/if}
        </p>
        {#if d.steps && d.steps.length > 0}
          <div>
            <h4 class="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--ha-secondary-text-color)]">{t("report.steps")}</h4>
            <ol class="list-decimal space-y-1 pl-5" data-testid="report-hints">
              {#each d.steps as h, i (i)}
                <li class="text-[var(--ha-primary-text-color)]">{hintText(t, h)}</li>
              {/each}
            </ol>
          </div>
        {/if}
        {#if d.evidence && d.evidence.length > 0}
          <div>
            <h4 class="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--ha-secondary-text-color)]">{t("report.evidence")}</h4>
            <ul class="list-disc space-y-1 pl-5 text-[var(--ha-secondary-text-color)]" data-testid="report-evidence">
              {#each d.evidence as e, i (i)}
                <li>{e}</li>
              {/each}
            </ul>
          </div>
        {/if}
      </div>
    {:else if report.error}
      <p class="text-[var(--fui-error-text)]">{report.error}</p>
    {/if}

    {#if !compact}
      {#if findings.length > 0}
        <div>
          <h4 class="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--ha-secondary-text-color)]">{t("report.findings")}</h4>
          <ul class="space-y-1" data-testid="report-findings">
            {#each findings as f, i (i)}
              <li class="flex flex-wrap items-center gap-2">
                <Badge variant={f.ok ? "success" : "danger"}>{f.ok ? t("report.finding_ok") : t("report.finding_failed")}</Badge>
                <span class="font-mono text-xs">{f.probe}</span>
                {#if f.diagnosis && (f.diagnosis.code || f.diagnosis.summary)}
                  <span class="text-[var(--ha-secondary-text-color)]">{diagnosisText(t, f.diagnosis)}</span>
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if fabrics.length > 0}
        <div>
          <h4 class="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--ha-secondary-text-color)]">{t("report.fabrics")}</h4>
          <ul class="space-y-1 text-xs" data-testid="report-fabrics">
            {#each fabrics as f, i (i)}
              <li>
                <span class="font-mono">#{f.index ?? "?"}</span>
                {f.ecosystem || t("report.ecosystem_unknown")}
                {#if f.own}<Badge variant="muted">{t("report.fabric_own")}</Badge>{/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      <div>
        <h4 class="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--ha-secondary-text-color)]">{t("report.timeline")}</h4>
        {#if steps.length === 0}
          <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("report.timeline_empty")}</p>
        {:else}
          <ol class="space-y-1 text-xs" data-testid="report-timeline">
            {#each steps as s, i (i)}
              <li class="flex flex-wrap items-center gap-2">
                <span class="font-mono text-[var(--ha-secondary-text-color)]">{s.number}.{s.sub}</span>
                <span class="text-[var(--ha-primary-text-color)]">{s.name}</span>
                <Badge variant={resultVariant(s.result)}>{stepResultLabel(t, s.result)}</Badge>
                <span class="text-[var(--ha-secondary-text-color)]">{durationText(s.duration_ms)}</span>
                {#if s.error?.text}<span class="text-[var(--fui-error-text)]">{s.error.text}</span>{/if}
              </li>
            {/each}
          </ol>
        {/if}
      </div>
      {#each sections as sec, i (i)}
        <div data-testid="report-section">
          <h4 class="mb-1 flex flex-wrap items-center gap-2 text-xs font-medium uppercase tracking-wide text-[var(--ha-secondary-text-color)]">
            <span data-testid="report-section-title">{sec.title}</span>
            <span class="font-mono normal-case" title={t("report.section_source")} data-testid="report-section-source">{sec.source}</span>
          </h4>
          {#if sec.attrs && sec.attrs.length > 0}
            <dl class="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-xs" data-testid="report-section-attrs">
              {#each sec.attrs as a, j (j)}
                <dt class="font-mono text-[var(--ha-secondary-text-color)]">{a.key}</dt>
                <dd class="break-all text-[var(--ha-primary-text-color)]">{a.value}</dd>
              {/each}
            </dl>
          {/if}
          {#if sec.text}
            {#if sec.text.includes("\n")}
              <pre class="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-xs text-[var(--ha-primary-text-color)]" data-testid="report-section-text">{sec.text}</pre>
            {:else}
              <p class="mt-1 text-xs text-[var(--ha-primary-text-color)]" data-testid="report-section-text">{sec.text}</p>
            {/if}
          {/if}
          {#if sec.ref}
            <!-- The host's own report (contract 0.26.0). Its path is relative
                 to the host's base, which this page is not told: the id and
                 the path are shown as text, never as a guessed link (#141). -->
            <p class="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--ha-secondary-text-color)]" data-testid="report-section-ref">
              <span>{t("report.section_ref")}:</span>
              <span class="font-mono" data-testid="report-section-ref-id">{sec.ref.id}</span>
              {#if sec.ref.path}<span class="font-mono" data-testid="report-section-ref-path">{sec.ref.path}</span>{/if}
            </p>
          {/if}
        </div>
      {/each}

      {#if report.compact}
        <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("report.compact")}</p>
      {/if}
    {/if}
  {/if}
</div>
