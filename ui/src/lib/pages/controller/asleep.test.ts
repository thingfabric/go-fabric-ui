// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// What the pages do about a device that sleeps between its check-ins, and
// about one that is away.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import NodeHarness from "../../../test/NodeHarness.svelte";
import { body, testUI } from "../../../test/support";
import { type ControllerNodeDetail, type ControllerNodeList } from "../../api/client";
import Nodes from "./Nodes.svelte";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ID = "0000000000000011";
const detail = () => body<ControllerNodeDetail>("controller-node.200");

describe("a device that is not connected", () => {
  const list = (change: object): ControllerNodeList => {
    const l = body<ControllerNodeList>("controller-nodes.200");
    Object.assign(l.nodes[0], change);
    return l;
  };
  const page = (change: object, tab = "overview") => {
    const d = detail();
    Object.assign(d.node, change);
    const ui = testUI({ fixtures: ["controller-status.200"], answers: { [`GET /controller/nodes/${ID}`]: { status: 200, body: d }, [`GET /controller/nodes/${ID}/fabrics`]: { status: 200, body: { fabrics: [] } } } });
    render(NodeHarness, { ui, nodeId: ID, tab });
    return { ui, d };
  };

  it("asleep is a state of its own, not a failure", async () => {
    const ui = testUI({ answers: { "GET /controller/nodes": { status: 200, body: list({ connection: "disconnected", asleep: true }) } } });
    render(Harness, { ui, page: Nodes });
    const row = async (name: string) => (await screen.findByText(name)).closest("tr")!;
    expect(await row("Kitchen")).toHaveTextContent("controller.asleep.badge");
    expect(await row("Kitchen")).not.toHaveTextContent("controller.connection.disconnected");
    const under = async (state: string) => {
      await fireEvent.change(screen.getByLabelText("controller.nodes.filter_connection"), { target: { value: state } });
      return ["Kitchen", "Contact Sensor", "Hallway Bridge"].filter((n) => screen.queryByText(n));
    };
    expect(await under("asleep")).toEqual(["Kitchen", "Contact Sensor"]);
    expect(await under("disconnected")).toEqual([]);
  });

  it("says on every tab that what is shown is older, and when it is expected", async () => {
    page({ connection: "disconnected", asleep: true, next_check_in: "2030-05-04T10:00:00Z" }, "endpoints");
    expect(await screen.findByTestId("node-away")).toHaveTextContent("controller.asleep.hint controller.asleep.next");
    cleanup();
    page({ connection: "disconnected" }, "endpoints");
    expect(await screen.findByTestId("node-away")).toHaveTextContent("controller.node.away");
    cleanup();
    page({ connection: "connected" }, "endpoints");
    await screen.findByTestId("node-title");
    expect(screen.queryByTestId("node-away")).toBeNull();
  });
});

describe("removing a node whose device never answers again", () => {
  const show = (change: object, capable = true) => {
    const l = body<ControllerNodeList>("controller-nodes.200");
    l.nodes = [{ ...l.nodes[0], ...change }];
    const status = body<{ capabilities: object }>("controller-status.200");
    Object.assign(status.capabilities, { local_removal: capable });
    const id = l.nodes[0].node_id_hex;
    const ui = testUI({ answers: { "GET /controller/status": { status: 200, body: status }, "GET /controller/nodes": { status: 200, body: l }, [`POST /controller/nodes/${id}/forget`]: { status: 204 } } });
    render(Harness, { ui, page: Nodes });
    return { ui, id };
  };

  it.each(["disconnected", "waiting_for_discovery", "reconnecting"])("is confirmed and tells the server so: %s", async (connection) => {
    const { ui, id } = show({ connection });
    await ui.controller.loadStatus();
    await fireEvent.click(await screen.findByText("controller.nodes.forget_local"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.nodes.forgotten"));
    expect(ui.confirmSpy).toHaveBeenCalledTimes(1);
    expect(ui.confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ title: "controller.nodes.forget_local_confirm", confirmLabel: "controller.nodes.forget_local" }));
    expect(ui.confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ typed: { text: "Kitchen", label: 'controller.nodes.forget_local_typed:{"name":"Kitchen"}' } }));
    expect(ui.sent.find((s) => s.path.endsWith(`${id}/forget`))?.body).toEqual({ confirm: "forget-without-device" });
  });

  it("asks for the name the list shows, or for the node id", async () => {
    const asked = async (names: object) => {
      const { ui, id } = show({ connection: "disconnected", ...names });
      await ui.controller.loadStatus();
      await fireEvent.click(await screen.findByText("controller.nodes.forget_local"));
      await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
      const [{ typed }] = ui.confirmSpy.mock.calls[0] as unknown as [{ typed: { text: string } }];
      cleanup();
      return [typed.text, `0x${id}`];
    };
    expect((await asked({ node_label: "", product_name: "Plug" }))[0]).toBe("Plug");
    for (const label of ["", "  "]) {
      const [text, id] = await asked({ node_label: label, product_name: "" });
      expect(text).toBe(id);
    }
  });

  it("sends nothing where the host's dialog has no field for it", async () => {
    const { ui } = show({ connection: "disconnected" });
    ui.confirmSpy.mockImplementation(async () => true);
    await ui.controller.loadStatus();
    await fireEvent.click(await screen.findByText("controller.nodes.forget_local"));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(ui.sent.some((s) => s.method === "POST")).toBe(false);
  });

  it.each([
    ["reconnecting", true],
    ["disconnected", false],
  ])("points at the ordinary removal while the device may be back at once: %s", async (connection, said) => {
    const { ui } = show({ connection });
    await ui.controller.loadStatus();
    await fireEvent.click(await screen.findByText("controller.nodes.forget_local"));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
    const [{ body: text }] = ui.confirmSpy.mock.calls[0] as unknown as [{ body: string }];
    expect(text.includes("controller.nodes.forget_local_reconnecting")).toBe(said);
  });

  for (const [why, change, capable] of [
    ["the device is connected", { connection: "connected" }, true],
    ["it only sleeps", { connection: "disconnected", asleep: true }, true],
    ["the server cannot", { connection: "disconnected" }, false],
  ] as const) {
    it(`is not offered where ${why}`, async () => {
      const { ui } = show(change, capable);
      await ui.controller.loadStatus();
      await screen.findByText("common.remove");
      expect(screen.queryByText("controller.nodes.forget_local")).toBeNull();
    });
  }
});

describe("a device that was away", () => {
  const away = (is: string) => {
    const d = detail();
    Object.assign(d.node, { connection: is });
    return { status: 200, body: d };
  };
  const moved = (ui: ReturnType<typeof testUI>) => ui.controller.applyEvent({ type: "node_updated", data: { node_id_hex: ID } });

  for (const tab of ["acl", "bindings", "icd", "fabrics"]) {
    it(`is asked again for what the ${tab} tab shows once it is back, and not for every report`, async () => {
      const ui = testUI({ fixtures: ["controller-status.200", `controller-node-${tab}.200`], answers: { [`GET /controller/nodes/${ID}`]: away("connected") } });
      render(NodeHarness, { ui, nodeId: ID, tab });
      const reads = (end: string) => ui.sent.filter((s) => s.method === "GET" && s.path.split("?")[0].endsWith(end)).length;
      const data = () => ui.sent.filter((s) => s.method === "GET" && s.path.includes(tab)).length;
      await waitFor(() => expect(data()).toBeGreaterThan(0));
      const first = data();

      let node = reads(ID);
      moved(ui);
      await waitFor(() => expect(reads(ID)).toBeGreaterThan(node));
      ui.answer(`GET /controller/nodes/${ID}`, away("disconnected"));
      moved(ui);
      expect(await screen.findByTestId("node-away")).toHaveTextContent("controller.node.away_since");
      expect(data()).toBe(first);

      node = reads(ID);
      ui.answer(`GET /controller/nodes/${ID}`, away("connected"));
      moved(ui);
      await waitFor(() => expect(screen.queryByTestId("node-away")).toBeNull());
      await waitFor(() => expect(data()).toBe(2 * first));
    });
  }

  it("stays on the page with what was typed when one read of it fails, and goes when the server has it no more", async () => {
    const ui = testUI({ fixtures: ["controller-status.200"], answers: { [`GET /controller/nodes/${ID}`]: away("connected") } });
    render(NodeHarness, { ui, nodeId: ID, tab: "attributes" });
    await fireEvent.change(await screen.findByLabelText("controller.attributes.cluster"), { target: { value: "0x0028" } });
    const field = await screen.findByLabelText<HTMLInputElement>("controller.attributes.attribute");
    await fireEvent.input(field, { target: { value: "0x1234" } });
    const reads = () => ui.sent.filter((s) => s.path.endsWith(`/nodes/${ID}`)).length;
    const before = reads();
    ui.answer(`GET /controller/nodes/${ID}`, { status: 502, body: { code: "node_error", title: "no answer", status: 502, type: "x" } });
    moved(ui);
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByLabelText("controller.attributes.attribute")).toBe(field);
    expect(field.value).toBe("0x1234");
    ui.answer(`GET /controller/nodes/${ID}`, { status: 404, body: { code: "not_found", title: "no such node", status: 404, type: "x" } });
    moved(ui);
    await waitFor(() => expect(screen.queryByLabelText("controller.attributes.attribute")).toBeNull());
  });
});

describe("a ping of a sleeping device", () => {
  const PING = { reachable: false, method: "matter-read", per_address: true, error: "timeout", addresses: [{ ip: "[fd00::11]:5540", reachable: false, error: "timeout" }] };
  const ping = async (answer: object) => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-node.200"], answers: { [`POST /controller/nodes/${ID}/ping`]: { status: 200, body: answer } } });
    render(NodeHarness, { ui, nodeId: ID, tab: "overview" });
    await fireEvent.click(await screen.findByText("controller.ping.button"));
    return screen.findByTestId("ping-result");
  };

  it("finds it asleep, not unreachable", async () => {
    const result = await ping({ ...PING, asleep: true });
    expect(result).not.toHaveTextContent("controller.ping.unreachable");
    expect(result).not.toHaveTextContent("timeout");
    expect(result).toHaveTextContent("controller.asleep.badge");
  });

  it("finds one that is awake unreachable", async () => {
    expect(await ping(PING)).toHaveTextContent("controller.ping.unreachable");
  });
});
