// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, fixture, fixtureFetch, testUI } from "../../../test/support";
import { createClient } from "../../api/client";
import Commission from "./Commission.svelte";

// The scan chunk stands in for the camera: it reads the fixture's QR payload at once.
vi.mock("../../scan", () => ({
  startScan: async (_video: HTMLVideoElement, onCode: (payload: string) => void) => {
    onCode("MT:Y.K9042C00KA0648G00");
    return () => {};
  },
}));

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

// A commissioning request without its commissioning_id, which the page
// draws per attempt and the contract's pattern bounds.
function run(body: unknown): Record<string, unknown> {
  const { commissioning_id: id, ...rest } = (body ?? {}) as Record<string, unknown>;
  if (id !== undefined) expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  return rest;
}

describe("Controller Commission", () => {
  it("commissions by code and links the new node; the code field is cleared", async () => {
    const ui = testUI({ fixtures: ["controller-commission.200", "controller-nodes.200"] });
    render(Harness, { ui, page: Commission });
    const input = screen.getByLabelText("controller.commission.code") as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "34970112332" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    expect(await screen.findByText("controller.commission.succeeded")).toBeInTheDocument();
    expect(screen.getByText("0x0000000000000013").closest("a")?.getAttribute("href")).toBe("#/controller/node/0000000000000013");
    await waitFor(() => expect(input.value).toBe(""));
    const sent = ui.sent.find((s) => s.method === "POST")?.body as Record<string, unknown>;
    expect(typeof sent.commissioning_id).toBe("string");
    expect(run(sent)).toEqual(run(fixture("controller-commission.200").request.body));
  });

  describe("the code", () => {
    const code = () => screen.getByLabelText<HTMLInputElement>("controller.commission.code");
    const type = (value: string) => fireEvent.input(code(), { target: { value } });
    const start = () => fireEvent.click(screen.getByText("controller.commission.start"));

    it("stays after a failure, for the next attempt", async () => {
      render(Harness, { ui: testUI({ fixtures: ["controller-commission.404"] }), page: Commission });
      await type("34970112332");
      await start();
      await screen.findByText("controller.commission.failed");
      await waitFor(() => expect(screen.getByText("controller.commission.start").closest("button")).toBeEnabled());
      expect(code().value).toBe("34970112332");
    });

    it("of the next device, typed while one is commissioned, stays after the success", async () => {
      let go = () => {};
      const held = new Promise<void>((r) => (go = r));
      const ff = fixtureFetch(["controller-commission.200", "controller-nodes.200"]);
      const client = createClient("/api/v1", async (u, init) => {
        if (init?.method === "POST") await held;
        return ff.fetch(u, init);
      });
      render(Harness, { ui: testUI({ client }), page: Commission });
      await type("34970112332");
      await start();
      await type("12345678901");
      go();
      await screen.findByText("controller.commission.succeeded");
      await waitFor(() => expect(screen.getByText("controller.commission.start").closest("button")).toBeEnabled());
      expect(code().value).toBe("12345678901");
    });
  });

  it("shows the server's problem when no device answers", async () => {
    render(Harness, { ui: testUI({ fixtures: ["controller-commission.404"] }), page: Commission });
    await fireEvent.input(screen.getByLabelText("controller.commission.code"), { target: { value: "12345678901" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    expect(await screen.findByText("controller.commission.failed")).toBeInTheDocument();
    expect(screen.getByTestId("commission-progress")).toHaveTextContent("fabricui: no device answered");
  });

  // A failure that left a report (0.24.0): the panel shows its diagnosis
  // and guided steps from the public variant, the downloads and the copy,
  // and the issue only when the host configured an issue URL.
  it("opens the error panel of the report a failed commissioning left", async () => {
    const ui = testUI({ fixtures: ["controller-commission.404", "controller-diagnostic-report.200-pairing"] });
    render(Harness, { ui, page: Commission });
    await fireEvent.input(screen.getByLabelText("controller.commission.code"), { target: { value: "12345678901" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    const panel = await screen.findByTestId("commission-report");
    expect(ui.sent.map((x) => x.path)).toContain("/api/v1/controller/diagnostic-reports/0000000000000002?variant=public");
    // The test translator has no catalogue: go-fabric's English sentence stands.
    expect(panel).toHaveTextContent("No device answered the search for this code.");
    expect(within(panel).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(within(panel).getByTestId("report-download-public")).toBeInTheDocument();
    expect(within(panel).getByTestId("report-download-full")).toBeInTheDocument();
    expect(within(panel).getByTestId("report-copy-issue")).toBeInTheDocument();
    expect(within(panel).queryByTestId("report-open-issue")).toBeNull();
  });

  it("discovers devices and pairs one with its passcode", async () => {
    const ui = testUI({
      fixtures: ["controller-commission.200-discovered", "controller-nodes.200"],
      answers: { "GET /controller/discovery?timeout=5": fixture("controller-discovery.200").response },
    });
    render(Harness, { ui, page: Commission });
    await fireEvent.click(screen.getByText("controller.commission.search"));
    expect(await screen.findByText("Plug")).toBeInTheDocument();
    await fireEvent.input(screen.getByLabelText("controller.commission.passcode"), { target: { value: "20202021" } });
    await fireEvent.click(screen.getByText("controller.commission.pair"));
    await waitFor(() => expect(screen.getByText("controller.commission.succeeded")).toBeInTheDocument());
    expect(run(ui.sent.find((s) => s.method === "POST")?.body)).toEqual(run(fixture("controller-commission.200-discovered").request.body));
  });

  it("refuses a passcode out of range before any request", async () => {
    const ui = testUI({ answers: { "GET /controller/discovery?timeout=5": fixture("controller-discovery.200").response } });
    render(Harness, { ui, page: Commission });
    await fireEvent.click(screen.getByText("controller.commission.search"));
    await screen.findByText("Plug");
    await fireEvent.click(screen.getByText("controller.commission.pair"));
    expect(ui.toastSpy.error).toHaveBeenCalledWith("controller.commission.passcode_invalid");
    expect(ui.sent.some((s) => s.method === "POST")).toBe(false);
  });

  it("follows the stream's progress", async () => {
    const ui = testUI();
    render(Harness, { ui, page: Commission });
    ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "failed", detail: "timeout" } });
    expect(await screen.findByText("controller.commission.failed")).toBeInTheDocument();
  });

  it("explains that the camera needs a secure context instead of offering the scan", () => {
    vi.stubGlobal("isSecureContext", false);
    render(Harness, { ui: testUI({}), page: Commission });
    expect(screen.getByTestId("scan-insecure")).toHaveTextContent("controller.commission.scan_insecure");
    expect(screen.queryByText("controller.commission.scan")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("fills the code from a scanned QR payload", async () => {
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn() } });
    const ui = testUI({});
    render(Harness, { ui, page: Commission });
    await fireEvent.click(screen.getByText("controller.commission.scan"));
    const input = screen.getByLabelText("controller.commission.code") as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("MT:Y.K9042C00KA0648G00"));
    expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.commission.scan_read");
    // Nothing is sent before the operator starts the commissioning.
    expect(ui.sent).toEqual([]);
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "mediaDevices");
  });

  it("sends the terms acknowledgement when both values are set, and refuses one out of range (0.7.0)", async () => {
    const ui = testUI({ fixtures: ["controller-commission.200", "controller-nodes.200"] });
    render(Harness, { ui, page: Commission });
    await fireEvent.input(screen.getByLabelText("controller.commission.code"), { target: { value: "34970112332" } });
    await fireEvent.input(screen.getByTestId("commission-terms-version"), { target: { value: "70000" } });
    await fireEvent.input(screen.getByTestId("commission-terms-acknowledgements"), { target: { value: "1" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    expect(ui.toastSpy.error).toHaveBeenCalledWith("controller.commission.terms_invalid");
    expect(ui.sent.some((s) => s.method === "POST")).toBe(false);
    await fireEvent.input(screen.getByTestId("commission-terms-version"), { target: { value: "1" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    await waitFor(() => expect(ui.sent.some((s) => s.method === "POST")).toBe(true));
    expect(run(ui.sent.find((s) => s.method === "POST")?.body)).toEqual({ code: "34970112332", terms_and_conditions: { version: 1, acknowledgements: 1 } });
  });

  it("opens the terms block on terms_required and sends the same commissioning with the acknowledgement (0.8.0)", async () => {
    const ff = fixtureFetch(["controller-commission.409-terms-required", "controller-nodes.200"]);
    const client = createClient("/api/v1", ff.fetch);
    const ui = testUI({ client });
    render(Harness, { ui, page: Commission });
    await fireEvent.input(screen.getByLabelText("controller.commission.code"), { target: { value: "34970112332" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    const retry = await screen.findByTestId("commission-terms-retry");
    expect((screen.getByTestId("commission-terms") as HTMLDetailsElement).open).toBe(true);
    expect((screen.getByTestId("commission-terms-version") as HTMLInputElement).value).toBe("1");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("commission-terms-acknowledgements")));
    expect(screen.getByTestId("commission-progress")).toHaveTextContent('controller.commission.terms_required:{"version":1}');
    const date = new Date((946684800 + 852076800) * 1000).toLocaleDateString();
    expect(screen.getByTestId("commission-terms-deadline")).toHaveTextContent(`controller.commission.terms_deadline:${JSON.stringify({ date })}`);
    // Without an acknowledgement the retry is refused before any request.
    await fireEvent.click(retry);
    expect(ui.toastSpy.error).toHaveBeenCalledWith("controller.commission.terms_invalid");
    expect(ff.sent.filter((s) => s.method === "POST")).toHaveLength(1);
    ff.routes.set("POST /api/v1/controller/commission", fixture("controller-commission.200"));
    await fireEvent.input(screen.getByTestId("commission-terms-acknowledgements"), { target: { value: "1" } });
    await fireEvent.click(retry);
    expect(await screen.findByText("controller.commission.succeeded")).toBeInTheDocument();
    const posts = ff.sent.filter((s) => s.method === "POST");
    expect(posts.map((s) => run(s.body))).toEqual([{ code: "34970112332" }, { code: "34970112332", terms_and_conditions: { version: 1, acknowledgements: 1 } }]);
    // The retry is a run of its own, with an id of its own.
    const ids = posts.map((s) => (s.body as { commissioning_id?: string }).commissioning_id);
    expect(ids[0]).not.toBe(ids[1]);
    expect(screen.queryByTestId("commission-terms-retry")).toBeNull();
  });

  it("preselects the only credential and sends it (0.7.1)", async () => {
    const ui = testUI({
      fixtures: ["controller-status.200", "controller-commission.200", "controller-nodes.200"],
      answers: { "GET /controller/credentials": { status: 200, body: { credentials: [{ kind: "wifi", id: "home", name: "HomeNet" }] } } },
    });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Commission });
    const select = screen.getByLabelText("controller.commission.network") as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("wifi:home"));
    await fireEvent.input(screen.getByLabelText("controller.commission.code"), { target: { value: "34970112332" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    await waitFor(() => expect(ui.sent.some((s) => s.method === "POST")).toBe(true));
    expect(run(ui.sent.find((s) => s.method === "POST")?.body)).toEqual({ code: "34970112332", wifi_id: "home" });
  });

  it("preselects the default among several and names it (0.7.1)", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200"] });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Commission });
    const select = screen.getByLabelText("controller.commission.network") as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("thread:mesh"));
    expect(screen.getByText("controller.credential.kind_thread · mesh (controller.credential.default)")).toBeInTheDocument();
    expect(screen.queryByTestId("commission-ble-hint")).toBeNull();
  });

  it("shows the hint while no network is picked on a host with a central (0.7.1)", async () => {
    const ui = testUI({ fixtures: ["controller-status.200-ble", "controller-credentials.200"] });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Commission });
    const select = screen.getByLabelText("controller.commission.network") as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe("thread:mesh"));
    expect(screen.queryByTestId("commission-ble-hint")).toBeNull();
    await fireEvent.change(select, { target: { value: "" } });
    expect(await screen.findByTestId("commission-ble-hint")).toHaveTextContent("controller.commission.ble_hint");
    await fireEvent.click(screen.getByText("controller.commission.network_only"));
    await waitFor(() => expect(screen.queryByTestId("commission-ble-hint")).toBeNull());
  });

  it("says why Bluetooth LE was not used, and that it was (0.7.1)", async () => {
    const ui = testUI();
    render(Harness, { ui, page: Commission });
    // The wire bytes of fabricui's TestCommission_BLEDecision.
    ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "started" } });
    ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "started", ble: { used: false, reason: "no_network" } } });
    expect(await screen.findByTestId("commission-ble")).toHaveTextContent("controller.commission.ble_skipped.no_network");
    ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "started" } });
    ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "started", ble: { used: true } } });
    await waitFor(() => expect(screen.getByTestId("commission-ble")).toHaveTextContent("controller.commission.ble_used"));
  });

  it("lists the steps the stream reports under the progress (0.7.0)", async () => {
    const ui = testUI();
    render(Harness, { ui, page: Commission });
    ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "started" } });
    ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "started", step: { number: 2, sub: 1, name: "Discovery", phase: "started" } } });
    ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "started", step: { number: 2, sub: 1, name: "Discovery", phase: "succeeded" } } });
    const steps = await screen.findByTestId("commission-steps");
    expect(steps).toHaveTextContent("2.1");
    expect(steps).toHaveTextContent("Discovery");
    expect(steps).toHaveTextContent("controller.commission.step.succeeded");
    expect(ui.controller.progress.phase).toBe("started");
  });
});

describe("Commission — a failed pairing of a discovered device", () => {
  it("keeps the device listed when its pairing fails", async () => {
    const ui = testUI({
      answers: {
        "GET /controller/discovery?timeout=5": fixture("controller-discovery.200").response,
        "POST /controller/commission": { status: 502, body: { code: "pase_failed", title: "wrong passcode", status: 502, type: "x" } },
      },
    });
    render(Harness, { ui, page: Commission });
    await fireEvent.click(screen.getByText("controller.commission.search"));
    expect(await screen.findByText("Plug")).toBeInTheDocument();
    await fireEvent.input(screen.getByLabelText("controller.commission.passcode"), { target: { value: "20202021" } });
    await fireEvent.click(screen.getByText("controller.commission.pair"));
    await waitFor(() => expect(ui.sent.some((s) => s.method === "POST")).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("Plug")).toBeInTheDocument();
  });
});

describe("Commission — codes held past their use", () => {
  it("drops the code held for a terms retry when the terms block is closed", async () => {
    const ff = fixtureFetch(["controller-commission.409-terms-required", "controller-nodes.200"]);
    const ui = testUI({ client: createClient("/api/v1", ff.fetch) });
    render(Harness, { ui, page: Commission });
    await fireEvent.input(screen.getByLabelText("controller.commission.code"), { target: { value: "34970112332" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    await screen.findByTestId("commission-terms-retry");
    const block = screen.getByTestId("commission-terms") as HTMLDetailsElement;
    block.open = false;
    await fireEvent(block, new Event("toggle"));
    block.open = true;
    await fireEvent(block, new Event("toggle"));
    await waitFor(() => expect(screen.queryByTestId("commission-terms-retry")).toBeNull());
  });

  it("drops the passcode typed for a device a new search no longer lists", async () => {
    const ff = fixtureFetch([]);
    const found = fixture("controller-discovery.200").response;
    ff.routes.set("GET /api/v1/controller/discovery?timeout=5", { route: "", request: { method: "GET", path: "" }, response: found });
    const ui = testUI({ client: createClient("/api/v1", ff.fetch) });
    render(Harness, { ui, page: Commission });
    await fireEvent.click(screen.getByText("controller.commission.search"));
    expect(await screen.findByText("Plug")).toBeInTheDocument();
    await fireEvent.input(screen.getByLabelText("controller.commission.passcode"), { target: { value: "20202021" } });
    ff.routes.set("GET /api/v1/controller/discovery?timeout=5", { route: "", request: { method: "GET", path: "" }, response: { status: 200, body: { devices: [] } } });
    await fireEvent.click(screen.getByText("controller.commission.search"));
    await waitFor(() => expect(screen.queryByText("Plug")).toBeNull());
    ff.routes.set("GET /api/v1/controller/discovery?timeout=5", { route: "", request: { method: "GET", path: "" }, response: found });
    await fireEvent.click(screen.getByText("controller.commission.search"));
    expect(await screen.findByText("Plug")).toBeInTheDocument();
    expect((screen.getByLabelText("controller.commission.passcode") as HTMLInputElement).value).toBe("");
  });
});

describe("Commission — apart from its request", () => {
  const code = () => screen.getByLabelText<HTMLInputElement>("controller.commission.code");
  const event = (ui: ReturnType<typeof testUI>, data: object) => ui.controller.applyEvent({ type: "commissioning_progress", data } as never);

  /** The page on a server that runs commissionings on; the POST stays open until answered or cut. */
  async function begin() {
    const ff = fixtureFetch(["controller-nodes.200"]);
    const status = fixture("controller-status.200").response.body as { capabilities: object };
    status.capabilities = { ...status.capabilities, commission_operations: true };
    ff.routes.set("GET /api/v1/controller/status", { route: "", request: { method: "GET", path: "" }, response: { status: 200, body: status } });
    let answer: (r: Response) => void = () => {};
    let cut: (e: Error) => void = () => {};
    const client = createClient("/api/v1", (u, init) => {
      if (init?.method === "POST") {
        void ff.fetch(u, init);
        return new Promise<Response>((res, rej) => ((answer = res), (cut = rej)));
      }
      return ff.fetch(u, init);
    });
    const ui = testUI({ client });
    await ui.controller.loadStatus();
    const view = render(Harness, { ui, page: Commission });
    await fireEvent.input(code(), { target: { value: "34970112332" } });
    await fireEvent.click(screen.getByText("controller.commission.start"));
    await waitFor(() => expect(ff.sent.some((s) => s.method === "POST")).toBe(true));
    const id = (ff.sent.find((s) => s.method === "POST")!.body as { commissioning_id: string }).commissioning_id;
    const operation = (op: object) =>
      ff.routes.set(`GET /api/v1/controller/commission/operations/${id}`, { route: "", request: { method: "GET", path: "" }, response: { status: 200, body: { commissioning_id: id, seq: 9, started_at: "2030-01-01T00:00:00Z", steps: [], ...op } } });
    return { ui, ff, id, view, operation, answer: (status: number, b: unknown) => answer(new Response(JSON.stringify(b), { status })), cut: () => cut(new TypeError("gone")) };
  }

  it("a lost answer is no failure: the server is asked, and how it ended is shown", async () => {
    const { ui, cut, operation } = await begin();
    operation({ phase: "succeeded", cancellable: false, ended_at: "2030-01-01T00:01:00Z", node_id_hex: "0000000000000011", warnings: ["not_saved"] });
    cut();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("controller.commission.failed")).toBeNull();
    expect(screen.getByText("controller.commission.succeeded")).toBeInTheDocument();
    expect(screen.getByTestId("commission-warning")).toHaveTextContent("controller.commission.warning.not_saved");
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith('controller.commission.done:{"name":"Kitchen"}'));
    expect(code().value).toBe("");
  });

  it("an end nobody knows is said as such, and the code stays", async () => {
    const { cut } = await begin();
    cut();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("controller.commission.failed")).toBeNull();
    expect(screen.getByTestId("commission-unknown")).toHaveTextContent("controller.commission.unknown");
    expect(code().value).toBe("34970112332");
  });

  it("goes on when the page is left, and shows its end on return, once", async () => {
    const { ui, id, view } = await begin();
    view.unmount();
    event(ui, { commissioning_id: id, seq: 3, phase: "succeeded", node_id_hex: "0000000000000011" });
    const again = render(Harness, { ui, page: Commission });
    expect(await screen.findByText("controller.commission.succeeded")).toBeInTheDocument();
    again.unmount();
    render(Harness, { ui, page: Commission });
    expect(screen.queryByTestId("commission-progress")).toBeNull();
  });

  it("uses the code up where the page was left meanwhile", async () => {
    const { ui, view, answer } = await begin();
    view.unmount();
    answer(200, body("controller-commission.200"));
    await new Promise((r) => setTimeout(r, 20));
    expect(ui.unsaved.any()).toBe(false);
    render(Harness, { ui, page: Commission });
    expect(await screen.findByText("controller.commission.succeeded")).toBeInTheDocument();
    expect(code().value).toBe("");
  });

  it("keeps the code for the terms a device asked for while the page was left", async () => {
    const { ui, view, answer } = await begin();
    view.unmount();
    answer(409, body("controller-commission.409-terms-required"));
    await new Promise((r) => setTimeout(r, 20));
    expect(ui.unsaved.any()).toBe(true);
    render(Harness, { ui, page: Commission });
    expect(await screen.findByTestId("commission-terms-retry")).toBeInTheDocument();
    expect(screen.getByTestId("commission-terms-version")).toHaveValue("1");
    expect(code().value).toBe("34970112332");
  });

  it("uses a passcode up where the page was left meanwhile", async () => {
    const ff = fixtureFetch(["controller-nodes.200"]);
    ff.routes.set("GET /api/v1/controller/discovery?timeout=5", { route: "", request: { method: "GET", path: "" }, response: fixture("controller-discovery.200").response });
    let answer: (r: Response) => void = () => {};
    const ui = testUI({ client: createClient("/api/v1", (u, init) => (init?.method === "POST" ? new Promise<Response>((r) => (answer = r)) : ff.fetch(u, init))) });
    const view = render(Harness, { ui, page: Commission });
    await fireEvent.click(screen.getByText("controller.commission.search"));
    await fireEvent.input(await screen.findByLabelText("controller.commission.passcode"), { target: { value: "20202021" } });
    await fireEvent.click(screen.getByText("controller.commission.pair"));
    view.unmount();
    answer(new Response(JSON.stringify(body("controller-commission.200"))));
    await new Promise((r) => setTimeout(r, 20));
    expect(ui.unsaved.any()).toBe(false);
    render(Harness, { ui, page: Commission });
    expect(screen.queryByText("Plug")).toBeNull();
  });

  it("leaves no code to the next user when somebody signs out while it runs", async () => {
    const { ui, view, answer } = await begin();
    view.unmount();
    ui.reset();
    answer(502, { type: "about:blank", title: "gone", status: 502, code: "internal" });
    await new Promise((r) => setTimeout(r, 20));
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Commission });
    expect(code().value).toBe("");
    expect(ui.unsaved.any()).toBe(false);
  });

  it("is cancelled where the server can, and no longer once it cannot be taken back", async () => {
    const { ui, ff, id, answer } = await begin();
    expect(screen.queryByText("common.cancel")).toBeNull();
    event(ui, { commissioning_id: id, seq: 1, phase: "started", cancellable: true });
    ff.routes.set(`DELETE /api/v1/controller/commission/operations/${id}`, { route: "", request: { method: "DELETE", path: "" }, response: { status: 204 } });
    await fireEvent.click(await screen.findByText("common.cancel"));
    await waitFor(() => expect(ff.sent.some((s) => s.method === "DELETE")).toBe(true));
    answer(409, { code: "commissioning_cancelled", title: "cancelled", status: 409, type: "x" });
    expect(await screen.findByText("controller.commission.failed")).toBeInTheDocument();
    expect(screen.getByTestId("commission-progress")).toHaveTextContent("controller.commission.reason.cancelled");
  });

  it("offers no cancel once the last step has begun", async () => {
    const { ui, id } = await begin();
    event(ui, { commissioning_id: id, seq: 1, phase: "started", cancellable: true });
    await screen.findByText("common.cancel");
    event(ui, { commissioning_id: id, seq: 2, phase: "started", cancellable: false });
    await waitFor(() => expect(screen.queryByText("common.cancel")).toBeNull());
  });

  it("says what to do where the device may have joined", async () => {
    const { answer } = await begin();
    answer(502, { code: "commissioning_unconfirmed", title: "x", status: 502, type: "x" });
    await screen.findByText("controller.commission.failed");
    expect(screen.getByTestId("commission-progress")).toHaveTextContent("controller.commission.reason.unconfirmed");
  });

  // The operation carries its problem without detail.
  it.each([
    ["not_found", 404, undefined, "not_found"],
    ["node_error", 502, undefined, "node_error"],
    ["internal", 500, undefined, "internal"],
    ["bad_request", 400, undefined, "bad_request"],
    ["service_unready", 503, undefined, "stopping"],
    // The event told the end: the operation is not read any more.
    ["not_found", 404, "no_device", "no_device"],
    ["node_error", 502, "timeout", "timeout"],
    ["node_error", 502, "node_failed", "node_error"],
  ])("says in the page's words why one read back failed: %s %s %s", async (code, status, word, reason) => {
    const { ui, id, cut, operation } = await begin();
    if (word) event(ui, { commissioning_id: id, seq: 2, phase: "failed", detail: word });
    operation({ phase: "failed", cancellable: false, ended_at: "2030-01-01T00:01:00Z", problem: { code, title: "An English title", status, type: "x" } });
    cut();
    if (word) ui.controller.resync();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId("commission-progress")).toHaveTextContent(`controller.commission.reason.${reason}`);
    expect(screen.getByTestId("commission-progress")).not.toHaveTextContent("An English title");
  });

  it("shows the title of a problem the page has no words for", async () => {
    const { cut, operation } = await begin();
    operation({ phase: "failed", cancellable: false, problem: { code: "later_code", title: "Something newer", status: 409, type: "x" } });
    cut();
    await waitFor(() => expect(screen.getByTestId("commission-progress")).toHaveTextContent("Something newer"));
  });

  it("says so where the device is in the list already, and where it may be lost at a restart", async () => {
    const { answer, view } = await begin();
    answer(409, { code: "already_commissioned", title: "x", status: 409, type: "x" });
    await screen.findByText("controller.commission.failed");
    expect(screen.getByTestId("commission-progress")).toHaveTextContent("controller.commission.reason.already_commissioned");
    view.unmount();
    sessionStorage.clear();
    const next = await begin();
    event(next.ui, { commissioning_id: next.id, seq: 2, phase: "succeeded", node_id_hex: "0000000000000011", warnings: ["not_saved"] });
    expect(await screen.findByTestId("commission-warning")).toHaveTextContent("controller.commission.warning.not_saved");
  });

  it("is not mixed with one that runs elsewhere at the same time", async () => {
    const { ui, id } = await begin();
    const step = (name: string) => ({ step: { number: 2, sub: 2, name, phase: "started" } });
    event(ui, { commissioning_id: id, seq: 1, phase: "started", ...step("PASE of mine") });
    await screen.findByText("PASE of mine");
    event(ui, { commissioning_id: "other", seq: 1, phase: "started", ...step("PASE of the other") });
    event(ui, { commissioning_id: "other", seq: 2, phase: "failed", detail: "timeout" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("controller.commission.failed")).toBeNull();
    expect(screen.queryByText("PASE of the other")).toBeNull();
    expect(screen.getByText("PASE of mine")).toBeInTheDocument();
  });

  it("names one started elsewhere as such", async () => {
    const ui = testUI();
    render(Harness, { ui, page: Commission });
    event(ui, { commissioning_id: "other", seq: 1, phase: "failed", detail: "too_many" });
    expect(await screen.findByText("controller.commission.other")).toBeInTheDocument();
    expect(screen.getByTestId("commission-progress")).toHaveTextContent("controller.commission.reason.too_many");
  });
});
