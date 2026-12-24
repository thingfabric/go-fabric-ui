// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The issue schema for a host's own reports (#154): the neutral builders
// give a go-fabric report's title and text unchanged, a host's report the
// same shape, and the package exports them.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { issueText, issueTextOf, issueTitle, issueTitleOf } from "./index";
import type { DiagnosticReport } from "../api/client";

const pairing = {
  schema: "go-fabric.diagreport/v1",
  id: "0000000000000002",
  kind: "pairing",
  role: "controller",
  start: "2026-10-20T10:00:00Z",
  outcome: "failed",
  diagnosis: { code: "device-not-found" },
  steps: [
    { name: "Discovery", result: "failed" },
    { name: "PASE", result: "failed" },
  ],
} as unknown as DiagnosticReport;

describe("issue schema", () => {
  it("builds a go-fabric report's title and text through the neutral builders unchanged", () => {
    expect(issueTitle(pairing)).toBe("Diagnostic report: pairing (device-not-found) · controller · Discovery · 2026-10-20 · 0000000000000002");
    expect(issueTitleOf({ kind: "pairing", code: "device-not-found", outcome: "failed", context: ["controller"], failedStep: "Discovery", start: "2026-10-20T10:00:00Z", id: "0000000000000002" })).toBe(issueTitle(pairing));
    expect(issueTextOf("# R\n", { schema: "go-fabric.diagreport/v1", kind: "pairing", code: "device-not-found", id: "0000000000000002" }, "f.json")).toBe(issueText("# R\n", pairing, "f.json"));
  });

  it("titles a host's report with several context parts and drops the empty ones", () => {
    expect(issueTitleOf({ kind: "ccu-reachability", outcome: "failed", context: ["ccu/HmIP-RF", undefined, "HmIP-PS"], id: "r-1" })).toBe(
      "Diagnostic report: ccu-reachability (failed) · ccu/HmIP-RF · HmIP-PS · r-1",
    );
    expect(issueTitleOf({ kind: "k", code: "c", outcome: "failed", id: "r-2", start: "2026-12-20T05:00:00Z" })).toBe("Diagnostic report: k (c) · 2026-12-20 · r-2");
  });

  it("heads a host's issue text with its own schema marker", () => {
    const text = issueTextOf("# R\n", { schema: "openccu-loom.report/v1", kind: "k", id: "r-1" });
    expect(text.startsWith("Schema: `openccu-loom.report/v1`  \nKind: `k`  \nCode: `none`  \nReport: `r-1`\n\n# R\n")).toBe(true);
  });

  it("is exported as @thingfabric/fabric-ui/issue", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"));
    expect(pkg.exports["./issue"]).toEqual({ types: "./src/lib/issue/index.ts", default: "./src/lib/issue/index.ts" });
  });
});
