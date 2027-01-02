// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import Harness from "../../test/Harness.svelte";
import { body, testUI } from "../../test/support";
import NodeDiagnostics from "./node/Diagnostics.svelte";
import Operation from "./operation/Operation.svelte";
import Topology from "./node/Topology.svelte";
import { layoutGraph } from "../kit/graph-layout";

vi.mock("../kit/graph-layout", async (orig) => {
  const m = await orig<typeof import("../kit/graph-layout")>();
  return { ...m, layoutGraph: vi.fn(m.layoutGraph) };
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

const DIAG = ["node-sessions.200", "node-mdns.200", "node-compatibility.200", "node-events.200"];
const trace = { at: "2026-10-25T12:00:00Z", kind: "session" as const, severity: "info" as const, message: "m" };

describe("ages on an open page", () => {
  it("grow by the minute, and are read again while the page is visible", async () => {
    const ui = testUI({ fixtures: DIAG });
    render(Harness, { ui, page: NodeDiagnostics });
    await settle();
    expect(screen.getByText('node.diag.age_seconds:{"n":45}')).toBeInTheDocument();
    const reads = () => ui.sent.filter((s) => s.path.endsWith("/node/sessions")).length;
    // The server does not answer any more: the age still grows.
    ui.answer("GET /node/sessions", { status: 503, body: {} });
    await settle(60_000);
    expect(reads()).toBe(2);
    expect(screen.queryByText('node.diag.age_seconds:{"n":45}')).toBeNull();
    expect(screen.getAllByText('node.diag.age_minutes:{"n":1}').length).toBeGreaterThan(0);

    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await settle(300_000);
    expect(reads()).toBe(2);
    hidden.mockReturnValue("visible");
    await fireEvent(document, new Event("visibilitychange"));
    await settle();
    expect(reads()).toBe(3);
  });

  it("the uptime grows with them", async () => {
    const ui = testUI({ fixtures: ["operation-info.200", "operation-log-level.200", "operation-log.200"], answers: { "GET /operation/log?limit=2000": { status: 200, body: body("operation-log.200") } } });
    const info = { ...body<Record<string, unknown>>("operation-info.200"), uptime_s: 3540 };
    ui.answer("GET /operation/info", { status: 200, body: info });
    render(Harness, { ui, page: Operation });
    await settle();
    expect(screen.getByTestId("operation-info")).toHaveTextContent('{\\"m\\":59}');
    ui.answer("GET /operation/info", { status: 502, body: {} });
    await settle(60_000);
    expect(screen.getByTestId("operation-info")).toHaveTextContent('{\\"h\\":1,\\"m\\":0}');
  });
});

describe("a page that follows events", () => {
  it("shows an answer while newer events keep coming, one read at a time", async () => {
    const ui = testUI({ fixtures: DIAG });
    render(Harness, { ui, page: NodeDiagnostics });
    await settle();
    // Every read takes 3 s from now on, and an event comes every 500 ms.
    const orig = ui.client.events.bind(ui.client);
    let running = 0;
    let most = 0;
    let answers = 0;
    ui.client.events = async (...a) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 3000));
      running--;
      const l = await orig(...a);
      return { ...l, events: [{ ...trace, message: `answer ${++answers}` }] };
    };
    for (let i = 0; i < 20; i++) {
      ui.node.applyEvent({ type: "diagnostic_event", data: trace });
      await settle(500);
    }
    expect(most).toBe(1);
    expect(screen.getByText(/^answer \d$/)).toBeInTheDocument();
  });

  it("keeps the drawn graph when the answer is the same", async () => {
    const ui = testUI({ fixtures: ["node-topology.200"] });
    render(Harness, { ui, page: Topology });
    await settle();
    vi.mocked(layoutGraph).mockClear();
    ui.node.applyEvent({ type: "session_opened", data: {} } as never);
    await settle(2000);
    expect(ui.sent.filter((s) => s.path.endsWith("/node/topology")).length).toBe(2);
    expect(layoutGraph).not.toHaveBeenCalled();
  });
});
