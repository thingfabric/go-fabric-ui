// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The diagnostic reports card on both Diagnostics pages (contract 0.24.0):
// the kept reports newest first, a report opened with its diagnosis and
// the actions on it, a diagnosis run on demand that opens its report, the
// reload on diagnostic_report, and a host that keeps none (501); a pending
// node's host reports, or its notice without them (0.26.0).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, fixture, testUI } from "../../../test/support";
import type { ControllerStatus, DiagnosticReportSummary, Status } from "../../api/client";
import ControllerDiagnostics from "../controller/Diagnostics.svelte";
import NodeDiagnostics from "../node/Diagnostics.svelte";

afterEach(cleanup);

const CONTROLLER = ["controller-diagnostics.200", "controller-mdns.200", "controller-events.200", "controller-diagnostic-reports.200"];
const NODE = ["node-sessions.200", "node-mdns.200", "node-compatibility.200", "node-events.200", "node-diagnostic-reports.200"];
const listCalls = (ui: ReturnType<typeof testUI>, p: string) => ui.sent.filter((x) => x.path === `/api/v1${p}/diagnostic-reports`).length;

describe("Reports card", () => {
  it("lists the controller's reports and opens one in full with its actions", async () => {
    const ui = testUI({
      fixtures: CONTROLLER,
      answers: { "GET /controller/diagnostic-reports/0000000000000002?variant=full": fixture("controller-diagnostic-report.200-pairing").response },
    });
    render(Harness, { ui, page: ControllerDiagnostics });
    const card = await screen.findByTestId("reports-card");
    await waitFor(() => expect(within(card).getByText("No device answered the search for this code.")).toBeInTheDocument());
    await fireEvent.click(within(card).getByText("No device answered the search for this code."));
    const open = await within(card).findByTestId("report-open");
    expect(within(open).getByTestId("report-hints").children.length).toBe(4);
    expect(within(open).getByTestId("report-evidence")).toHaveTextContent("found no commissionable device");
    expect(within(open).getByTestId("report-timeline")).toBeInTheDocument();
    expect(within(open).getByTestId("report-download-full")).toBeInTheDocument();
  });

  it("offers the issue when the host configured an issue URL", async () => {
    const st = body<ControllerStatus>("controller-status.200");
    st.issue_url = "https://example.org/issues/new?title={title}&body={body}";
    const ui = testUI({
      fixtures: CONTROLLER,
      answers: {
        "GET /controller/status": { status: 200, body: st },
        "GET /controller/diagnostic-reports/0000000000000002?variant=full": fixture("controller-diagnostic-report.200-pairing").response,
      },
    });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: ControllerDiagnostics });
    const card = await screen.findByTestId("reports-card");
    await waitFor(() => expect(within(card).getByText("No device answered the search for this code.")).toBeInTheDocument());
    await fireEvent.click(within(card).getByText("No device answered the search for this code."));
    expect(await within(card).findByTestId("report-open-issue")).toBeInTheDocument();
  });

  it("runs the controller's start diagnosis and opens its report", async () => {
    const ui = testUI({ fixtures: CONTROLLER, answers: { "POST /controller/diagnostic-reports": fixture("controller-diagnose.200").response } });
    render(Harness, { ui, page: ControllerDiagnostics });
    const runs = await screen.findByTestId("reports-runs");
    await fireEvent.change(within(runs).getByLabelText("report.run.kind"), { target: { value: "startup" } });
    await fireEvent.click(within(runs).getByTestId("report-run"));
    await screen.findByTestId("report-open");
    const post = ui.sent.find((x) => x.method === "POST" && x.path === "/api/v1/controller/diagnostic-reports");
    expect(post?.body).toEqual({ kind: "startup" });
  });

  it("reloads on diagnostic_report", async () => {
    const ui = testUI({ fixtures: CONTROLLER });
    render(Harness, { ui, page: ControllerDiagnostics });
    await screen.findByText("No device answered the search for this code.");
    const before = listCalls(ui, "/controller");
    const head = body<{ reports: DiagnosticReportSummary[] }>("controller-diagnostic-reports.200").reports[0];
    ui.controller.applyEvent({ type: "diagnostic_report", data: head });
    await waitFor(() => expect(listCalls(ui, "/controller")).toBe(before + 1));
  });

  it("shows that the host keeps no reports (501)", async () => {
    const ui = testUI({ fixtures: ["controller-diagnostics.200", "controller-mdns.200", "controller-events.200", "controller-diagnostic-reports.501"] });
    render(Harness, { ui, page: ControllerDiagnostics });
    expect(await screen.findByText("report.not_served")).toBeInTheDocument();
    expect(ui.toastSpy.error).not.toHaveBeenCalled();
  });

  it("lists the node's reports with their fabric and endpoint, and asks a fabric's reachability", async () => {
    const ui = testUI({ fixtures: [...NODE, "node-diagnose.200"] });
    render(Harness, { ui, page: NodeDiagnostics });
    const card = await screen.findByTestId("reports-card");
    await waitFor(() => expect(within(card).getByText('report.peer_endpoint:{"endpoint":3}')).toBeInTheDocument());
    expect(within(card).getByText('report.peer_fabric:{"fabric":1}')).toBeInTheDocument();
    // Without a fabric the reachability cannot be asked.
    expect(within(card).getByTestId("report-run")).toBeDisabled();
    await fireEvent.change(within(card).getByLabelText("report.run.kind"), { target: { value: "startup" } });
    expect(within(card).getByTestId("report-run")).not.toBeDisabled();
  });

  it("offers the host's kinds its source declares in the node's selector and cuts one (0.25.0)", async () => {
    const ui = testUI({
      fixtures: [...NODE.filter((f) => f !== "node-diagnostic-reports.200"), "node-diagnostic-reports.200-host-kinds"],
      answers: { "POST /node/diagnostic-reports": fixture("node-diagnose.200").response },
    });
    render(Harness, { ui, page: NodeDiagnostics });
    const runs = await screen.findByTestId("reports-runs");
    const kind = within(runs).getByLabelText("report.run.kind") as HTMLSelectElement;
    await waitFor(() => expect([...kind.options].map((o) => o.value)).toContain("server"));
    expect([...kind.options].map((o) => o.value)).toEqual(["reachability", "command", "composition", "update", "startup", "server"]);
    await fireEvent.change(kind, { target: { value: "server" } });
    expect(within(runs).getByTestId("report-run")).not.toBeDisabled();
    await fireEvent.click(within(runs).getByTestId("report-run"));
    await screen.findByTestId("report-open");
    const post = ui.sent.find((x) => x.method === "POST" && x.path === "/api/v1/node/diagnostic-reports");
    expect(post?.body).toEqual({ kind: "server" });
  });

  it("offers no host kind the list does not declare", async () => {
    const ui = testUI({ fixtures: NODE });
    render(Harness, { ui, page: NodeDiagnostics });
    const card = await screen.findByTestId("reports-card");
    await waitFor(() => expect(within(card).getByText('report.peer_fabric:{"fabric":1}')).toBeInTheDocument());
    const kind = within(card).getByLabelText("report.run.kind") as HTMLSelectElement;
    expect([...kind.options].map((o) => o.value)).toEqual(["reachability", "command", "composition", "update", "startup"]);
  });

  it("offers the controller's host kinds and cuts one without a node (0.25.0)", async () => {
    const list = body<{ reports: DiagnosticReportSummary[] }>("controller-diagnostic-reports.200");
    const ui = testUI({
      fixtures: CONTROLLER,
      answers: {
        "GET /controller/diagnostic-reports": { status: 200, body: { ...list, diagnose_kinds: ["server"] } },
        "POST /controller/diagnostic-reports": fixture("controller-diagnose.200").response,
      },
    });
    render(Harness, { ui, page: ControllerDiagnostics });
    const runs = await screen.findByTestId("reports-runs");
    const kind = within(runs).getByLabelText("report.run.kind") as HTMLSelectElement;
    await waitFor(() => expect([...kind.options].map((o) => o.value)).toEqual(["reachability", "update", "startup", "server"]));
    await fireEvent.change(kind, { target: { value: "server" } });
    expect(within(runs).queryByLabelText("report.run.node")).toBeNull();
    await fireEvent.click(within(runs).getByTestId("report-run"));
    await screen.findByTestId("report-open");
    const post = ui.sent.find((x) => x.method === "POST" && x.path === "/api/v1/controller/diagnostic-reports");
    expect(post?.body).toEqual({ kind: "server" });
  });

  it("shows a host's own kind by its label and offers it in the filter once listed", async () => {
    const list = body<{ reports: DiagnosticReportSummary[] }>("node-diagnostic-reports.200");
    const server: DiagnosticReportSummary = { ...list.reports[0], id: "server-1", kind: "server", trigger: "start" };
    const later: DiagnosticReportSummary = { ...list.reports[0], id: "host-2", kind: "host-check" };
    const ui = testUI({ fixtures: NODE, answers: { "GET /node/diagnostic-reports": { status: 200, body: { reports: [server, later, ...list.reports] } } } });
    render(Harness, { ui, page: NodeDiagnostics });
    const card = await screen.findByTestId("reports-card");
    const filter = within(card).getByLabelText("report.kind_filter") as HTMLSelectElement;
    await waitFor(() => expect([...filter.options].map((o) => o.value)).toContain("server"));
    const values = [...filter.options].map((o) => o.value);
    // go-fabric's kinds first, then the host's in the order listed.
    expect(values.slice(-2)).toEqual(["server", "host-check"]);
    expect(values.indexOf("startup")).toBeLessThan(values.indexOf("server"));
  });

  it("shows a pending node's reports from its host, opens the linked one and offers the host's kinds only (0.26.0)", async () => {
    const st = body<Status>("node-status.200-pending");
    st.pending_report = "00000000000000c1";
    const ui = testUI({
      fixtures: ["node-diagnostic-reports.200-pending"],
      answers: {
        "GET /node/status": { status: 200, body: st },
        "GET /node/diagnostic-reports/00000000000000c1?variant=full": fixture("node-diagnostic-report.200").response,
      },
    });
    await ui.node.loadStatus();
    render(Harness, { ui, page: NodeDiagnostics, pageProps: { report: "00000000000000c1" } });
    expect(await screen.findByTestId("node-diag-pending")).toHaveTextContent("Waiting for the first device list.");
    const card = await screen.findByTestId("reports-card");
    expect(await within(card).findByTestId("report-open")).toBeInTheDocument();
    const kind = within(card).getByLabelText("report.run.kind") as HTMLSelectElement;
    await waitFor(() => expect([...kind.options].map((o) => o.value)).toEqual(["host-check"]));
    expect(listCalls(ui, "/node")).toBe(1);
    // Nothing of the node is read while it is pending.
    for (const p of ["/node/sessions", "/node/mdns", "/node/compatibility", "/node/events"]) expect(ui.sent.some((x) => x.path === `/api/v1${p}`)).toBe(false);
  });

  it("says so when a pending node's host keeps no reports for it (0.26.0)", async () => {
    const ui = testUI({
      fixtures: ["node-status.200-pending"],
      answers: {
        // Every node route answers a pending node alike: the fabrics' answer stands for the list's.
        "GET /node/diagnostic-reports": fixture("node-fabrics.503-pending").response,
      },
    });
    await ui.node.loadStatus();
    render(Harness, { ui, page: NodeDiagnostics });
    const card = await screen.findByTestId("reports-card");
    expect(await within(card).findByText("report.pending")).toBeInTheDocument();
    expect(within(card).queryByTestId("reports-runs")).toBeNull();
    expect(screen.queryByText("common.refresh")).toBeNull();
  });
});
