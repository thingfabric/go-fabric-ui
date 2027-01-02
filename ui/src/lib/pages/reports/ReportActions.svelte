<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- What a user does with a report (contract 0.24.0): download it in the
     public variant (Markdown or JSON, every identifier replaced) or,
     explicitly, in full (JSON, as recorded); copy the issue text; open an
     issue at the host's issue URL (Status.issue_url /
     ControllerStatus.issue_url) when the host configured one. Copy and
     issue take the public variant only: what leaves the page for a public
     tracker never carries an identifier.
     An issue URL cannot attach a file, and go-fabric's issue rule wants
     the report attached as public JSON (#146): copy and issue also save
     that file, and the issue text names it and asks to attach it.
     The issue text and the public JSON are fetched when the report is
     shown, so a click copies, saves and opens without an await before it:
     a browser grants the clipboard, a download and a new tab only within
     the click's activation. An issue whose text is too long for a URL
     opens no tab; the page says to copy the text and attach the file. -->
<script lang="ts">
  import { untrack } from "svelte";
  import type { ReportFile, ReportFormat, ReportVariant } from "../../api/client";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import Button from "../../kit/Button.svelte";
  import { issueText, issueTitle, issueUrl, saveFile, type TitleFields } from "./report";

  let {
    report,
    file,
    issueTemplate,
  }: {
    report: TitleFields & { schema?: string };
    file: (variant: ReportVariant, format: ReportFormat) => Promise<ReportFile>;
    issueTemplate?: string;
  } = $props();

  const { t, toast } = useFabricUI();
  let busy = $state(false);
  // The issue text of the report shown and its public JSON, null until
  // both are fetched (or when a fetch failed: then copy and issue stay
  // disabled — an issue without the file to attach is not offered).
  let body = $state<string | null>(null);
  let attachment = $state<ReportFile | null>(null);
  let bodyError = $state<string | null>(null);

  // The issue's template is the host's; a page shows the button only for
  // one the URL builder accepts (http or https).
  const canIssue = $derived(issueUrl(issueTemplate, "x", "x") !== undefined);

  // A newer report wins: the text of a report no longer shown is dropped.
  let seq = 0;
  $effect(() => {
    const id = report.id;
    const r = report;
    const mine = ++seq;
    body = null;
    attachment = null;
    bodyError = null;
    const get = untrack(() => file);
    Promise.all([get("public", "markdown"), get("public", "json")]).then(
      ([md, json]) => {
        if (mine !== seq || r.id !== id) return;
        attachment = json;
        body = issueText(md.text, r, json.filename);
      },
      (err: unknown) => {
        if (mine === seq) bodyError = problemText(t, err);
      },
    );
  });

  async function download(variant: ReportVariant, format: ReportFormat) {
    busy = true;
    try {
      saveFile(await file(variant, format));
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  // Saves the public JSON the issue text asks to attach, in the click.
  function saveAttachment(f: ReportFile) {
    saveFile(f);
    toast.info(t("report.attach_file", { file: f.filename }));
  }

  // Called in the click, before any await: the clipboard API is refused
  // outside the user's activation and on a page served over plain HTTP.
  function copyIssue() {
    if (body === null || attachment === null) return;
    void copy(body);
    saveAttachment(attachment);
  }

  // A page over plain HTTP has no clipboard at all: that is a failed copy,
  // and the file is saved all the same.
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("report.copied"));
    } catch {
      toast.error(t("report.copy_failed"));
    }
  }

  // Opens the tab in the click; a text too long for a URL opens none.
  function openIssue() {
    if (body === null || attachment === null) return;
    const target = issueUrl(issueTemplate, issueTitle(report), body);
    if (!target) return;
    if ("tooLong" in target) {
      saveFile(attachment);
      toast.info(t("report.issue_too_long", { file: attachment.filename }));
      return;
    }
    window.open(target.url, "_blank", "noopener,noreferrer");
    saveAttachment(attachment);
  }
</script>

<div class="flex flex-wrap items-center gap-2" data-testid="report-actions">
  <Button size="sm" variant="outline" disabled={busy} onclick={() => void download("public", "markdown")} data-testid="report-download-public">
    {t("report.download_public")}
  </Button>
  <Button size="sm" variant="outline" disabled={busy} onclick={() => void download("public", "json")} data-testid="report-download-public-json" title={t("report.download_public_json_hint")}>
    {t("report.download_public_json")}
  </Button>
  <Button size="sm" variant="outline" disabled={busy} onclick={() => void download("full", "json")} data-testid="report-download-full" title={t("report.download_full_hint")}>
    {t("report.download_full")}
  </Button>
  <Button size="sm" variant="outline" disabled={body === null || attachment === null} onclick={copyIssue} data-testid="report-copy-issue">
    {t("report.copy_issue")}
  </Button>
  {#if canIssue}
    <Button size="sm" disabled={body === null || attachment === null} onclick={openIssue} data-testid="report-open-issue">{t("report.open_issue")}</Button>
  {/if}
  {#if bodyError}
    <span class="text-xs text-[var(--fui-error-text)]" data-testid="report-issue-error">{bodyError}</span>
  {/if}
</div>
