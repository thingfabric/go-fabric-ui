// @vitest-environment happy-dom
// The actions on a report (contract 0.24.0, review M1): the public
// Markdown is fetched when the report is shown, so "Copy issue text"
// writes the clipboard and "Open issue" opens the tab within the click,
// with no await before either; an issue too long for a link opens no tab
// and says to copy the text; without an issue URL there is no issue.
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

function mount(text: string, issueTemplate?: string) {
  const ui = testUI();
  const file = vi.fn(async (): Promise<ReportFile> => ({ text, type: "text/markdown", filename: "r.md" }));
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  render(Harness, { ui, page: ReportActions, pageProps: { report, file, issueTemplate } });
  return { ui, file, writeText, open };
}

describe("ReportActions", () => {
  it("fetches the public Markdown once and copies the issue text in the click", async () => {
    const { file, writeText } = mount("# Public report");
    await waitFor(() => expect(screen.getByTestId("report-copy-issue")).not.toBeDisabled());
    expect(file).toHaveBeenCalledWith("public", "markdown");
    await fireEvent.click(screen.getByTestId("report-copy-issue"));
    // Synchronously within the click: no fetch between it and the write.
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]).toEqual([expect.stringContaining("Code: `device-not-found`")]);
    expect(file).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("report-open-issue")).toBeNull();
  });

  it("opens the issue in the click", async () => {
    const { open } = mount("# Public report", TEMPLATE);
    await waitFor(() => expect(screen.getByTestId("report-open-issue")).not.toBeDisabled());
    await fireEvent.click(screen.getByTestId("report-open-issue"));
    expect(open).toHaveBeenCalledTimes(1);
    const url = String(open.mock.calls[0][0]);
    expect(url.startsWith("https://example.org/issues/new?title=Diagnostic%20report%3A%20pairing")).toBe(true);
    expect(decodeURIComponent(url)).toContain("# Public report");
  });

  it("opens no tab for a text too long for a link and says to copy it", async () => {
    const { open, ui } = mount("x".repeat(ISSUE_URL_MAX), TEMPLATE);
    await waitFor(() => expect(screen.getByTestId("report-open-issue")).not.toBeDisabled());
    await fireEvent.click(screen.getByTestId("report-open-issue"));
    expect(open).not.toHaveBeenCalled();
    expect(ui.toastSpy.info).toHaveBeenCalledWith("report.issue_too_long");
  });
});
