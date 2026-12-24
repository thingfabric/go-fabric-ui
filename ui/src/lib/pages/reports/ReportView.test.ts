// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// A report's host sections (#141, contract 0.26.0): title, source, the
// attributes in the order the host gave them, the text — preformatted when
// it spans lines — and the reference to the host's own report as text, its
// id and path, never a link (the page knows no host base); compact shows none.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, testUI } from "../../../test/support";
import type { DiagnosticReport } from "../../api/client";
import ReportView from "./ReportView.svelte";

afterEach(cleanup);

function withSections(): DiagnosticReport {
  const report = body<DiagnosticReport>("controller-diagnostic-report.200-pairing");
  report.sections = [
    {
      source: "host.command",
      title: "Command",
      attrs: [
        { key: "zeta", value: "1" },
        { key: "alpha", value: "2" },
        { key: "mid", value: "3" },
      ],
      text: "line one\nline two",
      ref: { id: "cmd-0123456789abcdef", path: "reports/cmd-0123456789abcdef" },
    },
    { source: "host.note", title: "Note", text: "one line" },
  ];
  return report;
}

function mount(report: DiagnosticReport, compact = false) {
  render(Harness, { ui: testUI(), page: ReportView, pageProps: { report, compact } });
}

describe("ReportView sections", () => {
  it("renders each section with its attributes in the given order", () => {
    mount(withSections());
    const secs = screen.getAllByTestId("report-section");
    expect(secs).toHaveLength(2);
    const [cmd, note] = secs;
    expect(within(cmd).getByTestId("report-section-title")).toHaveTextContent("Command");
    expect(within(cmd).getByTestId("report-section-source")).toHaveTextContent("host.command");
    const keys = [...within(cmd).getByTestId("report-section-attrs").querySelectorAll("dt")].map((e) => e.textContent);
    const values = [...within(cmd).getByTestId("report-section-attrs").querySelectorAll("dd")].map((e) => e.textContent);
    expect(keys).toEqual(["zeta", "alpha", "mid"]);
    expect(values).toEqual(["1", "2", "3"]);
    const text = within(cmd).getByTestId("report-section-text");
    expect(text.tagName).toBe("PRE");
    expect(text.textContent).toBe("line one\nline two");

    expect(within(note).getByTestId("report-section-title")).toHaveTextContent("Note");
    expect(within(note).queryByTestId("report-section-attrs")).toBeNull();
    expect(within(note).getByTestId("report-section-text").tagName).toBe("P");
    expect(within(note).queryByTestId("report-section-ref")).toBeNull();
  });

  it("shows the reference's id and path as text, never as a link", () => {
    mount(withSections());
    const [cmd] = screen.getAllByTestId("report-section");
    const ref = within(cmd).getByTestId("report-section-ref");
    expect(within(ref).getByTestId("report-section-ref-id")).toHaveTextContent("cmd-0123456789abcdef");
    expect(within(ref).getByTestId("report-section-ref-path")).toHaveTextContent("reports/cmd-0123456789abcdef");
    expect(ref.querySelector("a")).toBeNull();
  });

  it("shows a reference without a path by its id", () => {
    const report = withSections();
    report.sections![0].ref = { id: "cmd-0123456789abcdef" };
    mount(report);
    const ref = screen.getAllByTestId("report-section-ref")[0];
    expect(within(ref).getByTestId("report-section-ref-id")).toHaveTextContent("cmd-0123456789abcdef");
    expect(within(ref).queryByTestId("report-section-ref-path")).toBeNull();
  });

  it("shows no section in the compact view", () => {
    mount(withSections(), true);
    expect(screen.queryByTestId("report-section")).toBeNull();
  });
});
