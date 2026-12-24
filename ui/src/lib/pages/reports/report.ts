// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The diagnostic reports of both families (contract 0.24.0): the texts a
// page shows for a report, the issue text and the issue URL. A diagnosis
// is translated by its code and a guided step by its id where the
// catalogue has them; otherwise go-fabric's English text is shown as the
// report carries it.
import type { DiagnosticReport, DiagnosticReportSummary, ReportDiagnosis, ReportFile, ReportHint } from "../../api/client";
import type { Translate } from "../../i18n";

/** The schema a report of this contract carries; a page reads no other as one. */
export const REPORT_SCHEMA = "go-fabric.diagreport/v1";

/** The responsibilities go-fabric's classifier names (diagreport.Responsibility). */
export const RESPONSIBILITIES = ["user", "environment", "device", "vendor", "module", "open", "none", "host"] as const;

/** The outcomes of a report. */
export const OUTCOMES = ["succeeded", "failed", "cancelled"] as const;

/** The kinds of report go-fabric keeps (diagreport.Kind). */
export const KINDS = ["pairing", "reachability", "composition", "command", "ota", "camera", "startup"] as const;

/**
 * The kinds a host of the family adds to a role's reports through the
 * source it hands the handler (Options.NodeReports, NodeEntry.Reports,
 * ControllerSource.DiagnosticReports) that the catalogue names:
 * go-fabric-server's own start and host report. Any other host kind shows
 * as written. Where the source cuts one on demand (diagnose_kinds, 0.25.0)
 * the selector names it by report.run.<kind>.
 */
export const HOST_KINDS = ["server"] as const;

/**
 * The kinds the filter offers: go-fabric's, then every other kind a list
 * held (a host's), in the order first seen — a host kind is offered only
 * where reports of it are kept.
 */
export function kindChoices(seen: readonly string[]): string[] {
  const out: string[] = [...KINDS];
  for (const k of seen) if (!out.includes(k)) out.push(k);
  return out;
}

/** An option of a run-diagnosis selector. */
export interface RunChoice {
  value: string;
  label: string;
}

/**
 * The run-diagnosis selector's options: the family's own (go-fabric's
 * kinds, with their labels), then the host's kinds its report source cuts
 * on demand (the list's diagnose_kinds, contract 0.25.0), each by its
 * catalogue label report.run.<kind>, else its report kind's label, else as
 * written.
 */
export function runChoices(t: Translate, own: readonly RunChoice[], host: readonly string[]): RunChoice[] {
  const out = [...own];
  for (const k of host) if (!out.some((o) => o.value === k)) out.push({ value: k, label: runLabel(t, k) });
  return out;
}

/** A host kind's run label: report.run.<kind>, else the kind's label. */
export function runLabel(t: Translate, kind: string): string {
  return translated(t, `report.run.${keyPart(kind)}`, kindLabel(t, kind));
}

/** The results of a timeline step. */
export const STEP_RESULTS = ["running", "succeeded", "failed", "skipped"] as const;

/** The catalogue key of a diagnosis code or a step id: its dashes as underscores. */
const keyPart = (s: string) => s.replace(/-/g, "_");

/** t(key), or fallback when the catalogue does not have key. */
function translated(t: Translate, key: string, fallback: string): string {
  const s = t(key);
  return s === key ? fallback : s;
}

/** The diagnosis's sentence: the catalogue's for its code, else go-fabric's English one. */
export function diagnosisText(t: Translate, d: Pick<ReportDiagnosis, "code" | "summary"> | undefined): string {
  if (!d?.code) return d?.summary ?? "";
  return translated(t, `report.code.${keyPart(d.code)}`, d.summary ?? d.code);
}

/** A summary's sentence, as diagnosisText reads a diagnosis. */
export function summaryText(t: Translate, s: DiagnosticReportSummary): string {
  return diagnosisText(t, { code: s.code, summary: s.summary });
}

/** A guided step: the catalogue's text for its id, else go-fabric's English one. */
export function hintText(t: Translate, h: ReportHint): string {
  return translated(t, `report.step.${keyPart(h.id)}`, h.text);
}

/** Who acts on a diagnosis, named; one go-fabric adds later shows as written. */
export function responsibilityLabel(t: Translate, r: string | undefined): string {
  if (!r) return "";
  return translated(t, `report.responsibility.${r}`, r);
}

/** A report kind, named; one go-fabric adds later shows as written. */
export function kindLabel(t: Translate, kind: string): string {
  return translated(t, `report.kind.${keyPart(kind)}`, kind);
}

/** A report outcome, named. */
export function outcomeLabel(t: Translate, outcome: string): string {
  return translated(t, `report.outcome.${outcome}`, outcome);
}

/** The badge variant of an outcome. */
export function outcomeVariant(outcome: string): "success" | "danger" | "warning" | "muted" {
  if (outcome === "succeeded") return "success";
  if (outcome === "failed") return "danger";
  if (outcome === "running") return "warning";
  return "muted";
}

/** A timeline step's result, named. */
export function stepResultLabel(t: Translate, result: string): string {
  return translated(t, `report.result.${result}`, result);
}

/** The fields of a report an issue title reads ([issueTitle]). */
export type TitleFields = Pick<DiagnosticReport, "kind" | "diagnosis" | "outcome" | "role" | "steps" | "start" | "id">;

/**
 * The issue's title (#151): what tells one report from another, nothing
 * that identifies the installation —
 * `Diagnostic report: <kind> (<code, else outcome>) · <role> · <failed step> · <start date> · <id>`.
 * The part up to the failed step names the problem, so reports of one
 * problem share it; the start date (UTC) and the id tell them apart. Every
 * field is one the public variant carries unchanged (go-fabric's
 * diagreport.Public replaces no kind, code, outcome, role, step name,
 * start or id); the error text stays out. The failed step is the first
 * whose result is "failed" (diagreport.StepFailed). A host that wants its
 * product or version in the title puts it around {title} in its issue
 * template (Options.IssueURL).
 */
export function issueTitle(r: TitleFields): string {
  return issueTitleOf({
    kind: r.kind,
    code: r.diagnosis?.code,
    outcome: r.outcome,
    context: [r.role],
    failedStep: (r.steps ?? []).find((s) => s.result === "failed")?.name,
    start: r.start,
    id: r.id,
  });
}

/**
 * The parts of an issue title, for any report: a go-fabric report reads
 * them through [issueTitle], a host's own report (one that is not a
 * DiagnosticReport) names them itself (#154), so every report's issue
 * follows one schema. context is what places the report — a go-fabric
 * report's role, a host's scope — in order; empty entries drop out, as
 * every other empty part does. failedStep is the first failed step's
 * name; start a date-time whose date (UTC, as written) the title keeps.
 */
export interface IssueTitleParts {
  kind: string;
  code?: string | null;
  outcome: string;
  context?: readonly (string | null | undefined)[];
  failedStep?: string | null;
  start?: string | null;
  id: string;
}

/** The issue title of [IssueTitleParts]; the schema [issueTitle] documents. */
export function issueTitleOf(p: IssueTitleParts): string {
  const head = `Diagnostic report: ${p.kind} (${p.code || p.outcome})`;
  const date = /^\d{4}-\d{2}-\d{2}/.exec(p.start ?? "")?.[0];
  return [head, ...(p.context ?? []), p.failedStep, date, p.id].filter((x): x is string => !!x).join(" · ");
}

/**
 * The issue text: the schema version and the code on top, then the
 * Markdown of the public variant as the server rendered it. The public
 * variant is the only one an issue carries. attachment is the file name of
 * the public JSON the page saves with the issue (#146): a URL cannot
 * attach a file, so the text asks the user to, naming the file as the
 * server named it — go-fabric's issue rule wants the report as JSON.
 */
export function issueText(markdown: string, r: Pick<DiagnosticReport, "kind" | "diagnosis" | "id"> & { schema?: string }, attachment?: string): string {
  return issueTextOf(markdown, { schema: r.schema || REPORT_SCHEMA, kind: r.kind, code: r.diagnosis?.code, id: r.id }, attachment);
}

/**
 * The head of an issue text, for any report (#154): the schema the report
 * names itself by — the marker the issue guard recognises a generated
 * report by —, its kind, its code and its id.
 */
export interface IssueHead {
  schema: string;
  kind: string;
  code?: string | null;
  id: string;
}

/** The issue text of any report: the head, the attach request, the public Markdown; the shape [issueText] documents. */
export function issueTextOf(markdown: string, h: IssueHead, attachment?: string): string {
  const head = [`Schema: \`${h.schema}\``, `Kind: \`${h.kind}\``, `Code: \`${h.code || "none"}\``, `Report: \`${h.id}\``].join("  \n");
  const attach = attachment ? `\n\n${attachLine(attachment)}` : "";
  return `${head}${attach}\n\n${markdown.trim()}\n`;
}

/** The issue text's request to attach the public JSON report, by its file name. */
export function attachLine(filename: string): string {
  return `**Attach the downloaded \`${filename}\` to this issue** (drag it into the text box). It is the public variant: every identifier is replaced.`;
}

/** The longest issue URL the page opens; past it the page opens none and says to copy the text. */
export const ISSUE_URL_MAX = 7000;

/**
 * The issue URL of the host's template (Options.IssueURL): {title} and
 * {body} replaced, each URL-encoded. Undefined for no template or one that
 * is not http or https; tooLong when the URL would be longer than
 * ISSUE_URL_MAX — a browser or a tracker cuts such a URL, and a clipboard
 * fallback cannot work once a tab has taken the focus.
 */
export function issueUrl(template: string | undefined, title: string, body: string): { url: string } | { tooLong: true } | undefined {
  if (!template) return undefined;
  let scheme: string;
  try {
    scheme = new URL(template.replace(/\{(title|body)\}/g, "x")).protocol;
  } catch {
    return undefined;
  }
  if (scheme !== "https:" && scheme !== "http:") return undefined;
  const fill = (b: string) => template.replace(/\{title\}/g, encodeURIComponent(title)).replace(/\{body\}/g, encodeURIComponent(b));
  const url = fill(body);
  return url.length <= ISSUE_URL_MAX ? { url } : { tooLong: true };
}

/** Saves a report file through the browser's download, under the name the server gave it. */
export function saveFile(f: ReportFile): void {
  const blob = new Blob([f.text], { type: f.type });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = f.filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 0);
}

/** A step's duration, compact: ms below a second, else seconds with one decimal. */
export function durationText(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}
