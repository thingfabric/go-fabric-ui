// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The actions on a report (contract 0.24.0): the public Markdown is
// fetched when the report is shown, so "Copy issue text" writes the
// clipboard and "Open issue" opens the tab within the click, with no
// await before either; an issue too long for a link opens no tab and
// says to copy the text; without an issue URL there is no issue. Copy
// and issue also save the public JSON the text asks to attach (#146);
// the full variant never travels with an issue.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, testUI } from "../../../test/support";
import type { DiagnosticReport, ReportFile } from "../../api/client";
import ReportActions from "./ReportActions.svelte";
import { ISSUE_URL_MAX } from "./report";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const report = body<DiagnosticReport>("controller-diagnostic-report.200-pairing");
const TEMPLATE = "https://example.org/issues/new?title={title}&body={body}";

const JSON_NAME = "go-fabric-pairing-r1-public.json";

function mount(text: string, issueTemplate?: string) {
  const ui = testUI();
  const file = vi.fn(async (variant: string, format: string): Promise<ReportFile> =>
    format === "json" ? { text: "{}", type: "application/json", filename: variant === "public" ? JSON_NAME : "full.json" } : { text, type: "text/markdown", filename: "r.md" },
  );
  const saved: string[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:x");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  render(Harness, { ui, page: ReportActions, pageProps: { report, file, issueTemplate } });
  return { ui, file, writeText, open, saved };
}

describe("ReportActions", () => {
  it("fetches the public Markdown and JSON once and copies the issue text and saves the JSON in the click", async () => {
    const { file, writeText, saved, ui } = mount("# Public report");
    await waitFor(() => expect(screen.getByTestId("report-copy-issue")).not.toBeDisabled());
    expect(file).toHaveBeenCalledWith("public", "markdown");
    expect(file).toHaveBeenCalledWith("public", "json");
    await fireEvent.click(screen.getByTestId("report-copy-issue"));
    // Synchronously within the click: no fetch between it and the write.
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]).toEqual([expect.stringContaining("Code: `device-not-found`")]);
    expect(writeText.mock.calls[0]).toEqual([expect.stringContaining(`Attach the downloaded \`${JSON_NAME}\``)]);
    expect(saved).toEqual([JSON_NAME]);
    expect(ui.toastSpy.info).toHaveBeenCalledWith(`report.attach_file:{"file":"${JSON_NAME}"}`);
    expect(file).toHaveBeenCalledTimes(2);
    expect(file).not.toHaveBeenCalledWith("full", expect.anything());
    expect(screen.queryByTestId("report-open-issue")).toBeNull();
  });

  it("without a clipboard (a page over plain HTTP) says so and still saves the JSON", async () => {
    const { ui, saved } = mount("# Public report");
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    await waitFor(() => expect(screen.getByTestId("report-copy-issue")).not.toBeDisabled());
    await fireEvent.click(screen.getByTestId("report-copy-issue"));
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledWith("report.copy_failed"));
    expect(saved).toEqual([JSON_NAME]);
    expect(ui.toastSpy.success).not.toHaveBeenCalled();
  });

  it("opens the issue in the click", async () => {
    const { open, saved } = mount("# Public report", TEMPLATE);
    await waitFor(() => expect(screen.getByTestId("report-open-issue")).not.toBeDisabled());
    await fireEvent.click(screen.getByTestId("report-open-issue"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(saved).toEqual([JSON_NAME]);
    const url = String(open.mock.calls[0][0]);
    expect(url.startsWith("https://example.org/issues/new?title=Diagnostic%20report%3A%20pairing")).toBe(true);
    // The title tells the report apart (#151): its failed step, its start date and its id.
    expect(decodeURIComponent(url)).toContain("title=Diagnostic report: pairing (device-not-found) · controller · Discovery · 2026-10-20 · 0000000000000002&");
    expect(decodeURIComponent(url)).toContain("# Public report");
  });

  it("opens no tab for a text too long for a link and says to copy it", async () => {
    const { open, ui, saved } = mount("x".repeat(ISSUE_URL_MAX), TEMPLATE);
    await waitFor(() => expect(screen.getByTestId("report-open-issue")).not.toBeDisabled());
    await fireEvent.click(screen.getByTestId("report-open-issue"));
    expect(open).not.toHaveBeenCalled();
    expect(ui.toastSpy.info).toHaveBeenCalledWith(`report.issue_too_long:{"file":"${JSON_NAME}"}`);
    expect(saved).toEqual([JSON_NAME]);
  });

  it("downloads the public JSON from its own button", async () => {
    const { file, saved } = mount("# Public report");
    await fireEvent.click(screen.getByTestId("report-download-public-json"));
    await waitFor(() => expect(saved).toContain(JSON_NAME));
    expect(file).toHaveBeenCalledWith("public", "json");
  });

  it("offers no issue when the public JSON cannot be fetched", async () => {
    const ui = testUI();
    const file = vi.fn(async (_v: string, format: string): Promise<ReportFile> => {
      if (format === "json") throw new Error("boom");
      return { text: "# r", type: "text/markdown", filename: "r.md" };
    });
    render(Harness, { ui, page: ReportActions, pageProps: { report, file, issueTemplate: TEMPLATE } });
    await waitFor(() => expect(screen.getByTestId("report-issue-error")).toBeInTheDocument());
    expect(screen.getByTestId("report-copy-issue")).toBeDisabled();
    expect(screen.getByTestId("report-open-issue")).toBeDisabled();
  });
});
