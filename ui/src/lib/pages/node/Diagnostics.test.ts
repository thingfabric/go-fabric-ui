// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// Ported from openccu-loom assets/ui/src/routes/matter/MatterDiagnostics.test.ts
// at b40b289a, on the contract fixtures (the endpoint cases moved to
// Endpoints.test.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, testUI } from "../../../test/support";
import type { Compatibility, DiagnosticEventList, EndpointList, Mdns, SessionList, Status as StatusT } from "../../api/client";
import Diagnostics from "./Diagnostics.svelte";
import Endpoints from "./Endpoints.svelte";
import { defaultT } from "../../i18n";

afterEach(cleanup);

const ALL = ["node-sessions.200", "node-mdns.200", "node-compatibility.200", "node-events.200", "node-endpoints.200"];

function renderDiag(answers: Parameters<typeof testUI>[0] extends infer O ? (O extends { answers?: infer A } ? A : never) : never = {}) {
  const ui = testUI({ fixtures: ALL, answers });
  render(Harness, { ui, page: Diagnostics });
  return ui;
}

describe("Diagnostics", () => {
  it("shows a discovery finding with its explanation", async () => {
    const m = body<Mdns>("node-mdns.200");
    m.findings = [{ severity: "error", code: "no_address", message: "No address is advertised." }];
    renderDiag({ "GET /node/mdns": { status: 200, body: m } });
    expect(await screen.findByText("node.diag.severity.error")).toBeInTheDocument();
    expect(screen.getByText("No address is advertised.")).toBeInTheDocument();
  });

  it("says when the node does not advertise at all", async () => {
    renderDiag({ "GET /node/mdns": { status: 200, body: { advertising: false, services: [], findings: [] } } });
    expect(await screen.findByText("node.diag.not_advertising")).toBeInTheDocument();
  });

  it("renders how long each controller has been quiet", async () => {
    renderDiag();
    expect(await screen.findByText('node.diag.age_seconds:{"n":45}')).toBeInTheDocument();
  });

  it("marks a session that carries no subscriptions, but not a pairing session", async () => {
    const s = body<SessionList>("node-sessions.200");
    s.sessions[0].subscriptions = 0;
    renderDiag({ "GET /node/sessions": { status: 200, body: s } });
    expect(await screen.findAllByText("node.diag.no_subscriptions")).toHaveLength(1);
    expect(screen.getByText("node.diag.pase")).toBeInTheDocument();
  });

  it("reports the session-table occupancy including ids reserved by incomplete handshakes", async () => {
    renderDiag();
    expect(await screen.findByTestId("occupancy")).toHaveTextContent('"reserved":1');
  });

  it("reports an ecosystem incompatibility for the paired controllers", async () => {
    const c = body<Compatibility>("node-compatibility.200");
    c.findings = [{ ecosystem: "amazon", code: "endpoint_ceiling", message: "Alexa drops a bridge above 90 endpoints." }];
    renderDiag({ "GET /node/compatibility": { status: 200, body: c } });
    expect(await screen.findByText("Alexa drops a bridge above 90 endpoints.")).toBeInTheDocument();
    // Under the echoing translator no ecosystem key resolves: it shows as written.
    expect(screen.getByText("apple")).toBeInTheDocument();
  });

  it("shows a recorded pairing failure", async () => {
    renderDiag();
    expect(await screen.findByText("A controller's pairing attempt was refused.")).toBeInTheDocument();
  });

  it("renders two identical events recorded in the same second", async () => {
    const ev = body<DiagnosticEventList>("node-events.200");
    ev.events = [ev.events[0], ev.events[0]];
    renderDiag({ "GET /node/events": { status: 200, body: ev } });
    expect(await screen.findAllByTestId("event")).toHaveLength(2);
  });

  it("reloads the trace in place once per burst of diagnostic_event", async () => {
    const ui = renderDiag();
    await screen.findByText("A controller's pairing attempt was refused.");
    const count = () => ui.sent.filter((s) => s.path === "/api/v1/node/events").length;
    expect(count()).toBe(1);
    const trace = { at: "2026-10-25T12:00:00Z", kind: "session" as const, severity: "info" as const, message: "m" };
    ui.node.applyEvent({ type: "diagnostic_event", data: trace });
    ui.node.applyEvent({ type: "diagnostic_event", data: trace });
    await vi.waitFor(() => expect(count()).toBe(2));
    // In place: the page never went back to its loading state.
    expect(screen.getByText("A controller's pairing attempt was refused.")).toBeInTheDocument();
  });

  it("does not claim an empty trace when the fetch failed", async () => {
    const ui = testUI({ fixtures: [...ALL, "node-sessions.503"] });
    render(Harness, { ui, page: Diagnostics });
    expect(await screen.findByText(/common\.error/)).toBeInTheDocument();
    expect(screen.queryByText("node.diag.events_empty")).toBeNull();
  });
});

describe("Endpoints", () => {
  it("lists the bridged endpoints with their names, device types and parents", async () => {
    const ui = testUI({ fixtures: ["node-endpoints.200"] });
    render(Harness, { ui, page: Endpoints });
    expect(await screen.findAllByTestId("endpoint")).toHaveLength(3);
    expect(screen.getByText("Kitchen lamp")).toBeInTheDocument();
    expect(screen.getByText("On/Off Light r4")).toBeInTheDocument();
    expect(screen.getByText('node.endpoints.part_of:{"id":3}')).toBeInTheDocument();
    expect(screen.getByText("node.endpoints.unreachable")).toBeInTheDocument();
  });

  it("links every endpoint, the root and the Aggregator to its page", async () => {
    const ui = testUI({ fixtures: ["node-endpoints.200", "node-surface.200"] });
    render(Harness, { ui, page: Endpoints });
    await screen.findAllByTestId("endpoint");
    expect(screen.getByText("Kitchen lamp").closest("a")).toHaveAttribute("href", "#/node/endpoint/2");
    const structural = screen.getByTestId("structural-endpoints");
    expect([...structural.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["#/node/endpoint/0", "#/node/endpoint/1"]);
    expect(structural).toHaveTextContent("node.endpoints.root");
    expect(structural).toHaveTextContent("#1 Aggregator");
  });

  it("shows the root alone from a server without the structural list", async () => {
    const list = body<Record<string, unknown>>("node-endpoints.200");
    const ui = testUI({ fixtures: ["node-surface.200"], answers: { "GET /node/endpoints": { status: 200, body: { ...list, structural: undefined } } } });
    render(Harness, { ui, page: Endpoints });
    await screen.findAllByTestId("endpoint");
    const structural = screen.getByTestId("structural-endpoints");
    expect([...structural.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["#/node/endpoint/0"]);
  });

  it("marks the endpoint whose surface changed, by its key, and none without a report", async () => {
    const ui = testUI({ fixtures: ["node-endpoints.200", "node-surface.200"] });
    render(Harness, { ui, page: Endpoints });
    const rows = await screen.findAllByTestId("endpoint");
    await screen.findByText("node.endpoints.surface_changed");
    // The node-surface.200 fixture announces one change, of "lamp-1".
    expect(rows.map((r) => r.textContent?.includes("node.endpoints.surface_changed"))).toEqual([true, false, false]);
  });

  it("matches an endpoint without a key by its number in the report", async () => {
    const eps = body<EndpointList>("node-endpoints.200");
    eps.endpoints[0].source = {};
    const ui = testUI({ fixtures: ["node-surface.200"], answers: { "GET /node/endpoints": { status: 200, body: eps } } });
    render(Harness, { ui, page: Endpoints });
    expect(await screen.findByText("node.endpoints.surface_changed")).toBeInTheDocument();
  });

  it("refetches when the store's topology epoch moves", async () => {
    const ui = testUI({ fixtures: ["node-endpoints.200", "node-status.200"] });
    render(Harness, { ui, page: Endpoints });
    await screen.findAllByTestId("endpoint");
    const count = () => ui.sent.filter((s) => s.path === "/api/v1/node/endpoints").length;
    expect(count()).toBe(1);
    ui.node.applyEvent({ type: "surface_changed", data: { endpoints: ["lamp-1"] } });
    await vi.waitFor(() => expect(count()).toBe(2));
  });

  it("says so when nothing is exposed", async () => {
    const ui = testUI({ answers: { "GET /node/endpoints": { status: 200, body: { endpoints: [] } } } });
    render(Harness, { ui, page: Endpoints });
    expect(await screen.findByText("node.endpoints.empty")).toBeInTheDocument();
  });

  it("re-announces for an admin and says so (0.7.0)", async () => {
    const ui = testUI({ fixtures: [...ALL, "node-status.200", "node-mdns-reannounce.204"] });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Diagnostics });
    await fireEvent.click(await screen.findByTestId("node-reannounce"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("node.diag.reannounced"));
    expect(ui.sent.some((s) => s.method === "POST" && s.path === "/api/v1/node/mdns/reannounce")).toBe(true);
  });

  it("shows the admin notice and no re-announce without admin rights (0.10.0)", async () => {
    const s = body<StatusT>("node-status.200");
    s.admin = false;
    delete s.csrf_token;
    const ui = testUI({ fixtures: ALL, answers: { "GET /node/status": { status: 200, body: s } } });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Diagnostics });
    expect(await screen.findByTestId("denied")).toHaveAttribute("data-code", "forbidden");
    expect(screen.queryByTestId("node-reannounce")).toBeNull();
  });

  it("lists the session parameters", async () => {
    const ui = testUI({ fixtures: [...ALL, "node-status.200"] });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Diagnostics });
    const params = await screen.findByTestId("session-parameters");
    expect(params).toHaveTextContent("0x01050000");
    expect(params).toHaveTextContent("500 ms");
    expect(params).toHaveTextContent("node.diag.params.tcp_no");
  });

  it("renders two interface findings with the same code and no service", async () => {
    const m = body<Mdns>("node-mdns.200");
    m.findings = [
      { severity: "error", code: "interface_not_found", message: "Interface eth9 not found." },
      { severity: "error", code: "interface_not_found", message: "Interface wlan9 not found." },
    ];
    renderDiag({ "GET /node/mdns": { status: 200, body: m } });
    expect(await screen.findByText("Interface eth9 not found.")).toBeInTheDocument();
    expect(screen.getByText("Interface wlan9 not found.")).toBeInTheDocument();
  });
});

describe("Endpoints — overlapping loads", () => {
  it("shows the newer list when the older answer arrives last", async () => {
    const ui = testUI({ fixtures: ["node-endpoints.200", "node-surface.200"] });
    const full = body<EndpointList>("node-endpoints.200");
    const one: EndpointList = { ...full, endpoints: full.endpoints.slice(0, 1) };
    let release: (() => void) | undefined;
    let calls = 0;
    ui.client.endpoints = async () => {
      if (++calls === 1) return new Promise((resolve) => (release = () => resolve(full)));
      return one;
    };
    render(Harness, { ui, page: Endpoints });
    await vi.waitFor(() => expect(release).toBeDefined());
    ui.node.applyEvent({ type: "endpoints_changed", data: {} });
    await vi.waitFor(() => expect(screen.getAllByTestId("endpoint")).toHaveLength(1));
    release!();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getAllByTestId("endpoint")).toHaveLength(1);
  });
});

describe("Diagnostics — ecosystems the catalogue does not name", () => {
  it("shows an unknown ecosystem as its value, a known one by its label", async () => {
    const c = body<Compatibility>("node-compatibility.200");
    c.ecosystems = [{ ...c.ecosystems[0], fabric_index: 1, ecosystem: "apple" }, { ...c.ecosystems[0], fabric_index: 2, ecosystem: "tuya" }];
    c.findings = [{ ecosystem: "tuya", code: "x", message: "Tuya finding." }];
    const ui = testUI({ fixtures: ALL, answers: { "GET /node/compatibility": { status: 200, body: c } }, t: defaultT });
    render(Harness, { ui, page: Diagnostics });
    expect(await screen.findByText("Tuya finding.")).toBeInTheDocument();
    expect(screen.getByText("Apple")).toBeInTheDocument();
    expect(screen.getAllByText("tuya")).toHaveLength(2);
    expect(screen.queryByText("node.diag.ecosystem.tuya")).toBeNull();
  });
});
