// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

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
import { ISSUE_URL_MAX, KINDS, diagnosisText, hintText, issueText, issueTitle, issueUrl, kindChoices, kindLabel, responsibilityLabel, runChoices, summaryText } from "./report";

const en = createTranslator(() => "en");
const de = createTranslator(() => "de");
const pairing = body<DiagnosticReport>("controller-diagnostic-report.200-pairing");

describe("report texts", () => {
  it("offer the host's kinds after the family's own, by their run label or as written (0.25.0)", () => {
    const own = [{ value: "startup", label: "Start" }];
    expect(runChoices(en, own, ["server", "host-check", "startup"])).toEqual([
      { value: "startup", label: "Start" },
      { value: "server", label: "Server and host" },
      { value: "host-check", label: "host-check" },
    ]);
    expect(runChoices(de, own, ["server"])[1].label).toBe("Server und Host");
    expect(runChoices(en, own, [])).toEqual(own);
  });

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
    expect(issueTitle(pairing)).toBe("Diagnostic report: pairing (device-not-found) · controller · Discovery · 2026-10-20 · 0000000000000002");
    expect(text).not.toContain("Attach the downloaded");
  });

  it("ask in the issue text to attach the public JSON, by the server's file name (#146)", () => {
    const text = issueText("# Report\n", pairing, "go-fabric-pairing-x-public.json");
    expect(text).toContain("Attach the downloaded `go-fabric-pairing-x-public.json` to this issue");
    expect(text.indexOf("Attach")).toBeLessThan(text.indexOf("# Report"));
    expect(text.endsWith("# Report\n")).toBe(true);
  });

  it("fill the host's issue template, refuse one that is not http(s), and open none for a body too long for a URL", () => {
    const tpl = "https://example.org/issues/new?title={title}&body={body}";
    expect(issueUrl(tpl, "a b", "c&d")).toEqual({ url: "https://example.org/issues/new?title=a%20b&body=c%26d" });
    expect(issueUrl(undefined, "t", "b")).toBeUndefined();
    expect(issueUrl("javascript:alert({body})", "t", "b")).toBeUndefined();
    expect(issueUrl("not a url {body}", "t", "b")).toBeUndefined();
    expect(issueUrl(tpl, "t", "x".repeat(ISSUE_URL_MAX))).toEqual({ tooLong: true });
  });
});

describe("report kinds", () => {
  it("name a host's server kind, show another as written, and offer go-fabric's kinds before the host's", () => {
    expect(kindLabel(en, "server")).toBe("Server");
    expect(kindLabel(de, "startup")).toBe("Start");
    expect(kindLabel(de, "host-check")).toBe("host-check");
    expect(kindChoices([])).toEqual([...KINDS]);
    expect(kindChoices(["startup", "server", "host-check", "server"])).toEqual([...KINDS, "server", "host-check"]);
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

  describe("the issue title (#151)", () => {
    const startup = body<DiagnosticReport>("controller-diagnostic-report.200");
    const failedStart = (over: Partial<DiagnosticReport>): DiagnosticReport => ({
      ...startup,
      outcome: "failed",
      diagnosis: { ...startup.diagnosis, code: undefined },
      steps: [
        { ...startup.steps![0], result: "succeeded" },
        { ...startup.steps![1], result: "failed" },
      ],
      ...over,
    });

    it("names the kind, the code or else the outcome, the role, the failed step, the start date and the id", () => {
      expect(issueTitle(startup)).toBe("Diagnostic report: startup (succeeded) · controller · 2026-10-20 · 0000000000000001");
      expect(issueTitle(failedStart({}))).toBe("Diagnostic report: startup (failed) · controller · Network · 2026-10-20 · 0000000000000001");
      // The first step whose result is "failed", not the last one shown.
      const two = failedStart({ steps: [{ ...startup.steps![0], result: "failed" }, { ...startup.steps![1], result: "failed" }] });
      expect(issueTitle(two)).toContain(" · Store · ");
    });

    it("tells two startup reports apart by outcome, failed step, start date and id, and keeps one problem's part before the date", () => {
      const a = failedStart({ id: "startup-1", start: "2026-12-18T10:00:00Z" });
      const b = failedStart({ id: "startup-1", start: "2026-12-19T10:00:00Z" });
      const c = failedStart({ id: "startup-2", start: "2026-12-19T10:00:00Z" });
      expect(new Set([issueTitle(startup), issueTitle(a), issueTitle(b), issueTitle(c)]).size).toBe(4);
      const problem = (t: string) => t.slice(0, t.indexOf(" · 2026-"));
      expect(problem(issueTitle(a))).toBe(problem(issueTitle(c)));
      expect(issueTitle(failedStart({ steps: [{ ...startup.steps![0], result: "failed" }] }))).not.toBe(issueTitle(a));
    });

    it("needs the id: two reports of one day and one problem differ by it alone (the bite)", () => {
      const a = failedStart({ id: "startup-1" });
      const b = failedStart({ id: "startup-2" });
      expect(issueTitle(a)).not.toBe(issueTitle(b));
      expect(issueTitle({ ...a, id: "" })).toBe(issueTitle({ ...b, id: "" }));
    });

    it("carries no error text and no identifier of the report", () => {
      const r = failedStart({ error: "dial udp [fe80::1%en0]:5540: node 0x00000000DEADBEEF unreachable", fabrics: [{ index: 1 } as never] });
      const title = issueTitle(r);
      expect(title).not.toContain("fe80");
      expect(title).not.toContain("DEADBEEF");
      expect(title).not.toContain("unreachable");
      expect(title).toBe(issueTitle(failedStart({})));
    });

    it("leaves out what a report does not carry", () => {
      expect(issueTitle({ kind: "server", diagnosis: {}, outcome: "failed", role: "", steps: null, start: "", id: "r-1" } as DiagnosticReport)).toBe(
        "Diagnostic report: server (failed) · r-1",
      );
    });
  });
});
