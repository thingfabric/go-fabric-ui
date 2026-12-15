// The report texts (contract 0.24.0): a diagnosis translated by its code
// and a step by its id where the catalogue has them, go-fabric's English
// text otherwise; the issue text on the public Markdown with the schema
// and the code; the issue URL of the host's template; and the client's
// download of a report as the file the server names.
import { describe, expect, it, vi } from "vitest";
import { createClient } from "../../api/client";
import { createTranslator } from "../../i18n";
import { body } from "../../../test/support";
import type { DiagnosticReport } from "../../api/client";
import { ISSUE_URL_MAX, diagnosisText, hintText, issueText, issueTitle, issueUrl, responsibilityLabel, summaryText } from "./report";

const en = createTranslator(() => "en");
const de = createTranslator(() => "de");
const pairing = body<DiagnosticReport>("controller-diagnostic-report.200-pairing");

describe("report texts", () => {
  it("translate a code and a step the catalogue has, and keep go-fabric's text for one it lacks", () => {
    const d = pairing.diagnosis;
    expect(d.code).toBe("device-not-found");
    expect(diagnosisText(en, d)).toBe(d.summary);
    expect(diagnosisText(de, d)).toBe("Kein Gerät hat auf die Suche nach diesem Code geantwortet.");
    const unknown = { code: "a-code-go-fabric-adds-later", summary: "A sentence in English." };
    expect(diagnosisText(de, unknown)).toBe("A sentence in English.");
    const h = d.steps![0];
    expect(hintText(en, h)).toBe(h.text);
    expect(hintText(de, h)).not.toBe(h.text);
    expect(hintText(de, { id: "a-step-go-fabric-adds-later", text: "Do this." })).toBe("Do this.");
    expect(responsibilityLabel(de, "environment")).toBe("Netzwerk / Umgebung");
    expect(responsibilityLabel(de, "someone-new")).toBe("someone-new");
    expect(summaryText(de, { id: "x", kind: "pairing", role: "controller", start: "", end: "", outcome: "failed", summary: "S" })).toBe("S");
  });

  it("build the issue text on the public Markdown with the schema, the kind and the code", () => {
    const text = issueText("# Report\n\nbody\n", pairing);
    expect(text).toContain("Schema: `go-fabric.diagreport/v1`");
    expect(text).toContain("Code: `device-not-found`");
    expect(text).toContain("Kind: `pairing`");
    expect(text.endsWith("# Report\n\nbody\n")).toBe(true);
    expect(issueTitle(pairing)).toBe("Diagnostic report: pairing (device-not-found)");
  });

  it("fill the host's issue template, refuse one that is not http(s), and move a long body to the clipboard", () => {
    const tpl = "https://example.org/issues/new?title={title}&body={body}";
    expect(issueUrl(tpl, "a b", "c&d", "short")).toEqual({ url: "https://example.org/issues/new?title=a%20b&body=c%26d", clipboard: false });
    expect(issueUrl(undefined, "t", "b", "s")).toBeUndefined();
    expect(issueUrl("javascript:alert({body})", "t", "b", "s")).toBeUndefined();
    expect(issueUrl("not a url {body}", "t", "b", "s")).toBeUndefined();
    const long = issueUrl(tpl, "t", "x".repeat(ISSUE_URL_MAX), "short");
    expect(long).toEqual({ url: "https://example.org/issues/new?title=t&body=short", clipboard: true });
  });
});

describe("report download", () => {
  it("answers the text with the server's media type and file name, sent with the admin headers", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response("# Report", {
        status: 200,
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": 'attachment; filename="go-fabric-pairing-0000000000000002-public.md"' },
      }),
    );
    const c = createClient("/api/v1", fetchImpl);
    c.setToken("test-token");
    const f = await c.controllerDiagnosticReportFile("0000000000000002", "public", "markdown");
    expect(f).toEqual({ text: "# Report", type: "text/markdown; charset=utf-8", filename: "go-fabric-pairing-0000000000000002-public.md" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/controller/diagnostic-reports/0000000000000002?variant=public&format=markdown");
    expect((init.headers as Record<string, string>)["X-Fabric-UI-Token"]).toBe("test-token");
    await c.forNode("second").diagnosticReportFile("00000000000000a1", "full", "json");
    expect((fetchImpl.mock.calls[1] as unknown as [string])[0]).toBe("/api/v1/nodes/second/diagnostic-reports/00000000000000a1?variant=full&format=json");
  });

  it("refuses a report id outside the contract's pattern unsent", async () => {
    const fetchImpl = vi.fn();
    const c = createClient("/api/v1", fetchImpl);
    expect(() => c.diagnosticReport("../status")).toThrow(RangeError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
