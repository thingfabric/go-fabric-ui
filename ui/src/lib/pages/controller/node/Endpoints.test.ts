// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The controller's Endpoints tab against a node that repeats an id in its
// Descriptor lists.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/svelte";
import NodeHarness from "../../../../test/NodeHarness.svelte";
import { body, testUI, uncaught } from "../../../../test/support";
import type { ControllerNodeDetail } from "../../../api/client";

afterEach(cleanup);

const L = "0000000000000011";

async function renderDetail(detail: ControllerNodeDetail) {
  const u = uncaught();
  let thrown = "";
  try {
    const ui = testUI({ answers: { [`GET /controller/nodes/${L}`]: { status: 200, body: detail } } });
    render(NodeHarness, { ui, nodeId: L, tab: "endpoints" });
    await screen.findByTestId("endpoint-1");
  } catch (err) {
    thrown = String((err as Error).message).split("\n")[0];
  }
  u.stop();
  return { thrown, uncaught: u.errors, shown: screen.queryByTestId("endpoint-1") !== null };
}

describe("Endpoints tab — ids a node repeats", () => {
  it("shows an endpoint whose DeviceTypeList names a device type twice", async () => {
    const detail = body<ControllerNodeDetail>("controller-node.200");
    const ep1 = detail.endpoints.find((e) => e.endpoint === 1)!;
    ep1.device_types = [ep1.device_types[0], { ...ep1.device_types[0] }];
    expect(await renderDetail(detail)).toEqual({ thrown: "", uncaught: [], shown: true });
  });

  it("shows an endpoint whose server list names a cluster twice", async () => {
    const detail = body<ControllerNodeDetail>("controller-node.200");
    const ep1 = detail.endpoints.find((e) => e.endpoint === 1)!;
    ep1.clusters = [ep1.clusters[0], { ...ep1.clusters[0] }];
    expect(await renderDetail(detail)).toEqual({ thrown: "", uncaught: [], shown: true });
  });
});

describe("Endpoints tab — a tree the node's parts do not close", () => {
  it("lists an endpoint whose parent is not listed", async () => {
    const d = body<ControllerNodeDetail>("controller-node.200");
    d.endpoints.push({ ...d.endpoints[1], endpoint: 7, parent: 42 });
    const r = await renderDetail(d);
    expect(r).toEqual({ thrown: "", uncaught: [], shown: true });
    expect(screen.getByTestId("endpoint-7")).toBeInTheDocument();
  });

  it("survives an endpoint that names itself as its parent, and a cycle", async () => {
    const d = body<ControllerNodeDetail>("controller-node.200");
    d.endpoints.push({ ...d.endpoints[1], endpoint: 1, parent: 1 }, { ...d.endpoints[1], endpoint: 8, parent: 9 }, { ...d.endpoints[1], endpoint: 9, parent: 8 });
    const u = uncaught();
    const ui = testUI({ answers: { [`GET /controller/nodes/${L}`]: { status: 200, body: d } } });
    render(NodeHarness, { ui, nodeId: L, tab: "endpoints" });
    expect(await screen.findByTestId("endpoint-8")).toBeInTheDocument();
    u.stop();
    expect(u.errors).toEqual([]);
    expect(screen.getAllByTestId("endpoint-1")).toHaveLength(2);
    expect(screen.getByTestId("endpoint-9")).toBeInTheDocument();
  });
});

describe("Endpoints tab — a bridged device's identity (#120)", () => {
  it("shows the serial number, label, product and unique id where the endpoint serves them, nothing elsewhere", async () => {
    const detail = body<ControllerNodeDetail>("controller-node.200-bridge");
    const ui = testUI({ answers: { [`GET /controller/nodes/${L}`]: { status: 200, body: detail } } });
    render(NodeHarness, { ui, nodeId: L, tab: "endpoints" });
    const ep2 = await screen.findByTestId("endpoint-2");
    expect(within(ep2).getByTestId("bridged-serial")).toHaveTextContent("BD-2002");
    expect(within(ep2).getByTestId("bridged-label")).toHaveTextContent("Desk Lamp");
    expect(within(ep2).getByTestId("bridged-product")).toHaveTextContent("Lamp");
    expect(within(ep2).getByTestId("bridged-unique-id")).toHaveTextContent("lamp-2002");
    const ep3 = screen.getByTestId("endpoint-3");
    expect(within(ep3).queryByTestId("bridged-serial")).toBeNull();
    expect(within(ep3).getByTestId("bridged-label")).toHaveTextContent("Porch Light");
    expect(within(screen.getByTestId("endpoint-1")).queryByTestId("bridged-identity")).toBeNull();
  });
});
