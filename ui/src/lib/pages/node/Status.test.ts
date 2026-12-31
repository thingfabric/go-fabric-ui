// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, testUI } from "../../../test/support";
import type { Status as StatusT } from "../../api/client";
import Pair from "./Pair.svelte";
import Status from "./Status.svelte";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Status", () => {
  it("shows the snapshot: listening, healthy, counts, advertising, the open window", async () => {
    render(Harness, { ui: testUI({ fixtures: ["node-status.200"] }), page: Status });
    const card = await screen.findByTestId("node-status");
    for (const text of ["node.status.listening", "node.status.healthy", 'node.status.fabrics:{"count":2}', 'node.status.exposed:{"count":1}', "node.status.advertising"]) {
      expect(card).toHaveTextContent(text);
    }
  });

  it("reloads on a burst of health_sample and shows the new verdict", async () => {
    const s = body<StatusT>("node-status.200");
    const ui = testUI({ answers: { "GET /node/status": { status: 200, body: s } } });
    render(Harness, { ui, page: Status });
    expect(await screen.findByTestId("node-status")).toHaveTextContent("node.status.healthy");
    s.healthy = false;
    const sample = { healthy: false, note: "listener closed", sampled_at: "2026-10-25T12:00:00Z" };
    ui.node.applyEvent({ type: "health_sample", data: sample });
    ui.node.applyEvent({ type: "health_sample", data: sample });
    expect(await screen.findByText("node.status.unhealthy")).toBeInTheDocument();
    expect(ui.sent.filter((r) => r.path === "/api/v1/node/status")).toHaveLength(2);
  });

  it("counts the open window down from the node's remaining seconds, not its deadline (0.10.0)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-10-25T12:01:00Z"));
    render(Harness, { ui: testUI({ fixtures: ["node-status.200"] }), page: Status });
    const left = await screen.findByTestId("window-left");
    // The unit comes from the catalogue. window_remaining_seconds 300; the
    // deadline on this clock would give 240.
    expect(left).toHaveTextContent('(common.seconds_short:{"n":300})');
    await vi.advanceTimersByTimeAsync(5000);
    expect(left).toHaveTextContent(/\(common\.seconds_short:\{"n":29[45]\}\)/);
  });

  it("shows the duration when the server reports no deadline", async () => {
    const s = body<StatusT>("node-status.200");
    delete s.window_deadline;
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: s } } }), page: Status });
    expect(await screen.findByTestId("window-left")).toHaveTextContent('(common.seconds_short:{"n":300})');
  });

  it("shows the host's warnings in a card above the status, code as a chip", async () => {
    render(Harness, { ui: testUI({ fixtures: ["node-status.200"] }), page: Status });
    const card = await screen.findByTestId("host-warnings");
    expect(card).toHaveTextContent("node.warnings.title");
    expect(within(card).getByText("label_unresolved")).toBeInTheDocument();
    expect(within(card).getByText('The label "Basement" names no item.')).toBeInTheDocument();
    expect(within(card).getAllByRole("listitem")).toHaveLength(2);
    expect(within(card).getAllByText(/^node\.warnings\.since/)).toHaveLength(1);
    expect(card.compareDocumentPosition(screen.getByTestId("node-status")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Without admin rights a warning carries its code only: the card says
  // why, instead of a row of bare codes.
  it("says that an administrator sees the details when the warnings carry no message", async () => {
    const s = body<StatusT>("node-status.200");
    s.warnings = (s.warnings ?? []).map((w) => ({ ...w, message: "" }));
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: { ...s, admin: false, csrf_token: undefined } } } }), page: Status });
    const card = await screen.findByTestId("host-warnings");
    expect(within(card).getByText("label_unresolved")).toBeInTheDocument();
    expect(within(card).getByTestId("host-warnings-viewer")).toHaveTextContent("node.warnings.viewer");
    cleanup();
    render(Harness, { ui: testUI({ fixtures: ["node-status.200"] }), page: Status });
    expect(await screen.findByTestId("host-warnings")).toBeInTheDocument();
    expect(screen.queryByTestId("host-warnings-viewer")).toBeNull();
  });

  it("shows no warnings card when the host reports none", async () => {
    const s = body<StatusT>("node-status.200");
    delete s.warnings;
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: s } } }), page: Status });
    await screen.findByTestId("node-status");
    expect(screen.queryByTestId("host-warnings")).toBeNull();
  });

  it("shows the host's counters in a table under the warnings, verbatim (0.8.0)", async () => {
    render(Harness, { ui: testUI({ fixtures: ["node-status.200"] }), page: Status });
    const card = await screen.findByTestId("host-counters");
    expect(card).toHaveTextContent("node.counters.title");
    const cells = within(card).getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toEqual(["discards", "3", "Commands answered with success that acted on nothing."]);
    expect(screen.getByTestId("host-warnings").compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(screen.getByTestId("node-status")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows no counters table when the host reports none", async () => {
    const s = body<StatusT>("node-status.200");
    delete s.counters;
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: s } } }), page: Status });
    await screen.findByTestId("node-status");
    expect(screen.queryByTestId("host-counters")).toBeNull();
  });

  it("shows the surface row: level with its origin, profiles, extensions and the non-zero counts", async () => {
    render(Harness, { ui: testUI({ fixtures: ["node-status.200"] }), page: Status });
    const row = await screen.findByTestId("node-surface");
    for (const text of [
      "node.status.surface",
      'node.status.surface_level:{"level":"1.5.1","origin":"node.status.level_origin_explicit"}',
      'node.status.surface_profiles:{"profiles":"apple-home, home-assistant"}',
      'node.status.surface_extensions:{"extensions":"BD-chip-Thermostat-Events, BD-chip-TimeSynchronization-Features"}',
      'node.status.surface_withheld:{"count":1}',
      'node.status.surface_warnings:{"count":1}',
      'node.status.surface_changed:{"count":1}',
    ]) {
      expect(row).toHaveTextContent(text);
    }
    expect(row.compareDocumentPosition(within(screen.getByTestId("node-status")).getByText("node.status.enabled")) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("names the pin or the profiles as the level's origin and says when nothing is selected; zero counts get no chip", async () => {
    const s = body<StatusT>("node-status.200");
    s.surface = { ...s.surface!, level_origin: { kind: "pin" }, profiles: [], extensions: [], withheld_count: 0, warning_count: 0, changed_count: 0 };
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: s } } }), page: Status });
    const row = await screen.findByTestId("node-surface");
    expect(row).toHaveTextContent('node.status.surface_level:{"level":"1.5.1","origin":"node.status.level_origin_pin"}');
    expect(row).toHaveTextContent("node.status.surface_no_profile");
    expect(row).toHaveTextContent("node.status.surface_no_extension");
    for (const key of ["surface_withheld", "surface_warnings", "surface_changed"]) {
      expect(row).not.toHaveTextContent(`node.status.${key}`);
    }
    cleanup();
    s.surface = { ...s.surface!, level_origin: { kind: "profile", profiles: ["apple-home", "home-assistant"] } };
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: s } } }), page: Status });
    expect(await screen.findByTestId("node-surface")).toHaveTextContent('node.status.surface_level:{"level":"1.5.1","origin":"apple-home, home-assistant"}');
  });

  it("shows no surface row without a surface", async () => {
    const s = body<StatusT>("node-status.200");
    delete s.surface;
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: s } } }), page: Status });
    await screen.findByTestId("node-status");
    expect(screen.queryByTestId("node-surface")).toBeNull();
  });

  it("says so when the host serves no node", async () => {
    render(Harness, { ui: testUI({ fixtures: ["node-status.200-disabled"] }), page: Status });
    expect(await screen.findByText("node.status.disabled")).toBeInTheDocument();
    expect(screen.queryByTestId("node-surface")).toBeNull();
  });

  it("names a pending node's reason and since, and turns to the running node on the stream's resync (0.23.0)", async () => {
    const ui = testUI({ fixtures: ["node-status.200-pending"] });
    render(Harness, { ui, page: Status });
    const card = await screen.findByTestId("node-pending");
    expect(card).toHaveTextContent("node.status.pending");
    expect(screen.getByTestId("node-pending-reason")).toHaveTextContent("Waiting for the first device list.");
    expect(screen.getByTestId("node-pending-since")).toHaveTextContent("node.status.pending_since");
    expect(screen.queryByTestId("node-status")).toBeNull();
    // The node started: its stream ended, and the reconnection resyncs.
    ui.answer("GET /node/status", { status: 200, body: body<StatusT>("node-status.200") });
    ui.node.resync();
    expect(await screen.findByTestId("node-status")).toBeInTheDocument();
    expect(screen.queryByTestId("node-pending")).toBeNull();
  });

  it("links a pending node's report on the diagnostics page (0.26.0)", async () => {
    const s = body<StatusT>("node-status.200-pending");
    expect(s.pending_report).toBeUndefined();
    s.pending_report = "00000000000000c1";
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: s } } }), page: Status });
    const link = await screen.findByTestId("node-pending-report");
    expect(link).toHaveAttribute("href", "#/node/diagnostics?report=00000000000000c1");
  });

  it("names a pending node without a reason by the state alone (0.23.0)", async () => {
    const s = body<StatusT>("node-status.200-pending");
    delete s.pending_reason;
    render(Harness, { ui: testUI({ answers: { "GET /node/status": { status: 200, body: s } } }), page: Status });
    expect(await screen.findByTestId("node-pending-reason")).toHaveTextContent("node.status.pending_hint");
  });

  it("names a refused attestation and the boot reason (0.7.0)", async () => {
    render(Harness, { ui: testUI({ fixtures: ["node-status.200-attestation"] }), page: Status });
    const att = await screen.findByTestId("node-attestation");
    expect(att).toHaveTextContent("node.status.attestation");
    expect(att).toHaveTextContent("node: attestation files: open /data/dac.pem");
    expect(screen.getByTestId("node-boot-reason")).toHaveTextContent('node.status.boot_reason:{"reason":"node.status.boot_reason.5"}');
  });

  it("shows no attestation line when the files loaded", async () => {
    render(Harness, { ui: testUI({ fixtures: ["node-status.200"] }), page: Status });
    await screen.findByTestId("node-status");
    expect(screen.queryByTestId("node-attestation")).toBeNull();
    expect(screen.getByTestId("node-boot-reason")).toHaveTextContent("node.status.boot_reason.1");
  });

  it("shows the host's secrets hidden until revealed, and copies the value (0.17.0)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(Harness, { ui: testUI({ fixtures: ["node-status.200-secrets"] }), page: Status });
    const card = await screen.findByTestId("host-secrets");
    expect(card).toHaveTextContent("node.secrets.title");
    expect(within(card).getByText("API URL")).toBeInTheDocument();
    expect(within(card).getByText("Paste it into the Matter integration.")).toBeInTheDocument();
    const value = "ws://localhost:5580/ws?token=example-token";
    expect(card).not.toHaveTextContent(value);
    expect(within(card).getAllByTestId("host-secret-hidden")).toHaveLength(2);
    within(card).getByRole("button", { name: 'node.secrets.show_label:{"label":"API URL"}' }).click();
    expect(await within(card).findByText(value)).toBeInTheDocument();
    expect(within(card).getAllByTestId("host-secret-hidden")).toHaveLength(1);
    within(card).getByRole("button", { name: 'node.secrets.copy_label:{"label":"API token"}' }).click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("example-token"));
  });

  it("shows no secrets card when the status carries none", async () => {
    render(Harness, { ui: testUI({ fixtures: ["node-status.200"] }), page: Status });
    await screen.findByTestId("node-status");
    expect(screen.queryByTestId("host-secrets")).toBeNull();
  });
});

describe("a pending node without admin rights (0.30.0)", () => {
  const viewer = () => {
    const s = body<StatusT>("node-status.200-pending");
    s.admin = false;
    delete s.pending_reason;
    delete s.pending_report;
    return { status: 200, body: s };
  };

  it("says that the node is pending and since when, without a reason or a report", async () => {
    render(Harness, { ui: testUI({ answers: { "GET /node/status": viewer() } }), page: Status });
    expect(await screen.findByTestId("node-pending-reason")).toHaveTextContent("node.status.pending_hint");
    expect(screen.getByTestId("node-pending-since")).toBeInTheDocument();
    expect(screen.queryByTestId("node-pending-report")).toBeNull();
    expect(screen.getByTestId("node-pending")).not.toHaveTextContent(/undefined|null/);
  });

  it("takes the reason and the report away with the right", async () => {
    const s = body<StatusT>("node-status.200-pending");
    s.pending_report = "00000000000000c1";
    const ui = testUI({ answers: { "GET /node/status": { status: 200, body: s } } });
    render(Harness, { ui, page: Status });
    expect(await screen.findByTestId("node-pending-reason")).toHaveTextContent("Waiting for the first device list.");
    ui.answer("GET /node/status", viewer());
    await ui.node.loadStatus();
    await waitFor(() => expect(screen.getByTestId("node-pending-reason")).toHaveTextContent("node.status.pending_hint"));
    expect(screen.queryByTestId("node-pending-report")).toBeNull();
  });

  it("shows the pairing page's state without a reason", async () => {
    render(Harness, { ui: testUI({ answers: { "GET /node/status": viewer() } }), page: Pair });
    expect((await screen.findByTestId("pair-pending")).textContent?.trim()).toBe("node.pair.pending");
  });
});
