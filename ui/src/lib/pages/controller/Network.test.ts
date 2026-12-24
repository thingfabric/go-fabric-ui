// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The controller's Network page on the controller-topology fixtures: the
// graph of the controller with its nodes, the links of the commissioned
// nodes to their pages, the reload on topology_changed, the admin refresh
// (refused without admin rights) and the host that serves no graph (501).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, testUI } from "../../../test/support";
import type { TopologyGraph } from "../../api/client";
import Network from "./Network.svelte";
import Nodes from "./Nodes.svelte";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const nodeIds = () => screen.getAllByTestId("graph-node").map((g) => g.getAttribute("data-id"));
const graphNode = (id: string) => screen.getAllByTestId("graph-node").find((g) => g.getAttribute("data-id") === id)!;
const topo = (ui: ReturnType<typeof testUI>) => ui.sent.filter((x) => x.path.startsWith("/api/v1/controller/topology")).map((x) => x.path);

describe("Controller Network", () => {
  it("draws the controller's graph from GET /controller/topology", async () => {
    const ui = testUI({ fixtures: ["controller-topology.200"] });
    render(Harness, { ui, page: Network });
    await screen.findByTestId("graph");
    expect(screen.getByRole("group", { name: "controller.network.graph_label" })).toBeInTheDocument();
    expect(nodeIds()).toEqual(body<TopologyGraph>("controller-topology.200").nodes.map((n) => n.id));
    expect(topo(ui)).toEqual(["/api/v1/controller/topology"]);
  });

  it("draws a border router as a node of its own with its host name and names each kind in the legend (0.8.0)", async () => {
    const ui = testUI({ fixtures: ["controller-topology.200"] });
    render(Harness, { ui, page: Network });
    await screen.findByTestId("graph");
    const br = graphNode("br_CAFE0000CAFE0001");
    expect(br).toHaveAttribute("data-state", "ok");
    expect(br.getAttribute("aria-label")).toContain("otbr-kitchen");
    expect(br.querySelector("rect")?.getAttribute("stroke-dasharray")).toBe("6 3");
    await fireEvent.click(br);
    const panel = screen.getByTestId("graph-panel");
    for (const text of ["host_name", "OpenThread", "OTBR", "2026-10-25T11:55:00Z"]) expect(panel).toHaveTextContent(text);
    const legend = screen.getByTestId("network-legend");
    expect([...legend.querySelectorAll("li")].map((li) => li.getAttribute("data-kind"))).toEqual([
      "node",
      "peer",
      "thread_router",
      "thread_end_device",
      "wifi_ap",
      "border_router",
    ]);
  });

  it("links a commissioned node to its page and nothing else", async () => {
    const ui = testUI({ fixtures: ["controller-topology.200"] });
    render(Harness, { ui, page: Network });
    await screen.findByTestId("graph");
    const panel = screen.getByTestId("graph-panel");
    await fireEvent.click(graphNode("peer:0000000000000012"));
    expect(within(panel).getByRole("link")).toHaveAttribute("href", "#/controller/node/0000000000000012");
    for (const id of ["node", "unknown_0011223344556677", "ap_AABBCCDDEEFF"]) {
      await fireEvent.click(graphNode(id));
      expect(within(panel).queryByRole("link")).toBeNull();
    }
  });

  it("reloads once on a burst of topology_changed", async () => {
    vi.useFakeTimers();
    const ui = testUI({ fixtures: ["controller-topology.200"] });
    render(Harness, { ui, page: Network });
    await vi.waitFor(() => expect(screen.getByTestId("graph")).toBeInTheDocument());
    ui.controller.applyEvent({ type: "topology_changed", data: {} });
    ui.controller.applyEvent({ type: "topology_changed", data: {} });
    await vi.advanceTimersByTimeAsync(400);
    expect(topo(ui)).toHaveLength(2);
    expect(screen.getByTestId("graph")).toBeInTheDocument();
  });

  it("asks for a refreshed graph with refresh=true and keeps the graph when it is refused", async () => {
    const ui = testUI({ fixtures: ["controller-topology.200", "controller-topology.403"] });
    render(Harness, { ui, page: Network });
    await screen.findByTestId("graph");
    await fireEvent.click(screen.getByRole("button", { name: "controller.network.refresh" }));
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalled());
    expect(topo(ui)).toEqual(["/api/v1/controller/topology", "/api/v1/controller/topology?refresh=true"]);
    expect(ui.sent[1].headers["X-Fabric-UI-Token"]).toBe("test-token");
    expect(screen.getByTestId("graph")).toBeInTheDocument();
  });

  it("says the host serves no graph on 501, without the refresh", async () => {
    const ui = testUI({ fixtures: ["controller-topology.501"] });
    render(Harness, { ui, page: Network });
    expect(await screen.findByText("controller.network.not_served")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "controller.network.refresh" })).toBeNull();
    expect(screen.queryByTestId("graph")).toBeNull();
  });

  it("says there is nothing to draw without a commissioned node, and shows another failure with a retry", async () => {
    const g = body<TopologyGraph>("controller-topology.200");
    g.nodes = g.nodes.filter((n) => n.kind === "node");
    g.edges = [];
    render(Harness, { ui: testUI({ answers: { "GET /controller/topology": { status: 200, body: g } } }), page: Network });
    expect(await screen.findByText("controller.network.empty")).toBeInTheDocument();
    cleanup();
    const failing = testUI({ answers: { "GET /controller/topology": { status: 500, body: { code: "internal", title: "Internal", status: 500, type: "x", detail: "boom" } } } });
    render(Harness, { ui: failing, page: Network });
    expect(await screen.findByRole("button", { name: "common.reload" })).toBeInTheDocument();
  });
});

describe("Controller Nodes tabs", () => {
  it("switch between the list and the network", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200", "controller-topology.200"] });
    render(Harness, { ui, page: Nodes });
    await screen.findByText("Kitchen");
    const tabs = within(screen.getByRole("navigation", { name: "controller.nodes.tabs" })).getAllByRole("link");
    expect(tabs.map((t) => [t.textContent?.trim(), t.getAttribute("href")])).toEqual([
      ["controller.nodes.tab.list", "#/controller/nodes"],
      ["controller.nodes.tab.network", "#/controller/nodes?tab=network"],
    ]);
    await fireEvent.click(tabs[1]);
    await screen.findByTestId("graph");
    expect(screen.queryByText("Kitchen")).toBeNull();
    await fireEvent.click(within(screen.getByRole("navigation", { name: "controller.nodes.tabs" })).getAllByRole("link")[0]);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
  });
});

describe("Controller Network — reloads", () => {
  it("keeps the drawn graph and toasts when a stream reload fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ui = testUI({ fixtures: ["controller-topology.200"] });
    const g = body<TopologyGraph>("controller-topology.200");
    let calls = 0;
    ui.client.controllerTopology = async () => {
      if (++calls === 1) return g;
      throw new Error("boom");
    };
    render(Harness, { ui, page: Network });
    await vi.waitFor(() => expect(screen.getByTestId("graph")).toBeInTheDocument());
    ui.controller.applyEvent({ type: "topology_changed", data: {} });
    await vi.advanceTimersByTimeAsync(400);
    await vi.waitFor(() => expect(calls).toBe(2));
    await vi.waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalled());
    expect(screen.getByTestId("graph")).toBeInTheDocument();
  });

  it("shows the newer graph when an older reload answers last", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const ui = testUI({ fixtures: ["controller-topology.200"] });
    const full = body<TopologyGraph>("controller-topology.200");
    const gone = full.nodes.at(-1)!.id;
    const small: TopologyGraph = { ...full, nodes: full.nodes.slice(0, -1), edges: full.edges.filter((e) => e.source !== gone && e.target !== gone) };
    let calls = 0;
    let release: (() => void) | undefined;
    ui.client.controllerTopology = async () => {
      calls++;
      if (calls === 1) return full;
      if (calls === 2) return new Promise((resolve) => (release = () => resolve(full)));
      return small;
    };
    render(Harness, { ui, page: Network });
    await vi.waitFor(() => expect(screen.getByTestId("graph")).toBeInTheDocument());
    ui.controller.applyEvent({ type: "topology_changed", data: {} });
    await vi.advanceTimersByTimeAsync(400);
    await vi.waitFor(() => expect(release).toBeDefined());
    ui.controller.applyEvent({ type: "topology_changed", data: {} });
    await vi.advanceTimersByTimeAsync(400);
    await vi.waitFor(() => expect(nodeIds()).toHaveLength(small.nodes.length));
    release!();
    await vi.advanceTimersByTimeAsync(20);
    expect(nodeIds()).toHaveLength(small.nodes.length);
  });
});
