<!-- What a user does with a report (contract 0.24.0): download it in the
     public variant (Markdown, every identifier replaced) or, explicitly,
     in full (JSON, as recorded); copy the issue text; open an issue at the
     host's issue URL (Status.issue_url / ControllerStatus.issue_url) when
     the host configured one. Copy and issue take the public variant only:
     what leaves the page for a public tracker never carries an identifier
     (concept v14 §I.6, §I.7). An issue body too long for a URL is copied
     to the clipboard first and the issue opens with a short body. -->
<script lang="ts">
  import type { DiagnosticReport, ReportFile, ReportFormat, ReportVariant } from "../../api/client";
  import { useFabricUI } from "../../context";
  import { errorText } from "../../store.svelte";
  import Button from "../../kit/Button.svelte";
  import { issueText, issueTitle, issueUrl, saveFile } from "./report";

  let {
    report,
    file,
    issueTemplate,
  }: {
    report: Pick<DiagnosticReport, "id" | "kind" | "diagnosis"> & { schema?: string };
    file: (variant: ReportVariant, format: ReportFormat) => Promise<ReportFile>;
    issueTemplate?: string;
  } = $props();

  const { t, toast } = useFabricUI();
  let busy = $state(false);

  // The issue's template is the host's; a page shows the button only for
  // one the URL builder accepts (http or https).
  const canIssue = $derived(issueUrl(issueTemplate, "x", "x", "x") !== undefined);

  async function download(variant: ReportVariant, format: ReportFormat) {
    busy = true;
    try {
      saveFile(await file(variant, format));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      busy = false;
    }
  }

  async function publicText(): Promise<string> {
    return issueText((await file("public", "markdown")).text, report);
  }

  // The clipboard API is unavailable on a page served over plain HTTP:
  // a refusal surfaces.
  async function copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function copyIssue() {
    busy = true;
    try {
      if (await copy(await publicText())) toast.success(t("report.copied"));
      else toast.error(t("report.copy_failed"));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      busy = false;
    }
  }

  // The tab opens in the click, before the report is fetched: a popup
  // blocker refuses one opened after an await. It loses its opener and
  // then goes to the issue, or closes when the report cannot be read.
  async function openIssue() {
    busy = true;
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
      const body = await publicText();
      const target = issueUrl(issueTemplate, issueTitle(report), body, t("report.issue_body_clipboard"));
      if (!target) {
        tab?.close();
        return;
      }
      if (target.clipboard) {
        if (await copy(body)) toast.info(t("report.issue_clipboard"));
        else toast.error(t("report.copy_failed"));
      }
      if (tab) tab.location.href = target.url;
      else window.open(target.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      tab?.close();
      toast.error(errorText(err));
    } finally {
      busy = false;
    }
  }
</script>

<div class="flex flex-wrap items-center gap-2" data-testid="report-actions">
  <Button size="sm" variant="outline" disabled={busy} onclick={() => void download("public", "markdown")} data-testid="report-download-public">
    {t("report.download_public")}
  </Button>
  <Button size="sm" variant="outline" disabled={busy} onclick={() => void download("full", "json")} data-testid="report-download-full" title={t("report.download_full_hint")}>
    {t("report.download_full")}
  </Button>
  <Button size="sm" variant="outline" disabled={busy} onclick={() => void copyIssue()} data-testid="report-copy-issue">
    {t("report.copy_issue")}
  </Button>
  {#if canIssue}
    <Button size="sm" disabled={busy} onclick={() => void openIssue()} data-testid="report-open-issue">{t("report.open_issue")}</Button>
  {/if}
</div>
