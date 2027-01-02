// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { testUI } from "../../../test/support";
import Nodes from "./Nodes.svelte";

afterEach(cleanup);

describe("Controller Nodes", () => {
  it("lists the nodes with name, vendor, hex id and connection", async () => {
    render(Harness, { ui: testUI({ fixtures: ["controller-nodes.200"] }), page: Nodes });
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    expect(screen.getByText("Contact Sensor")).toBeInTheDocument();
    expect(screen.getByText("0x0000000000000011")).toBeInTheDocument();
    expect(screen.getAllByText("controller.connection.connected").length).toBeGreaterThan(0);
    expect(screen.getAllByText("controller.nodes.icd").length).toBe(1);
  });

  it("shows the node id in decimal and finds a node by it (#120)", async () => {
    render(Harness, { ui: testUI({ fixtures: ["controller-nodes.200"] }), page: Nodes });
    await screen.findByText("Kitchen");
    const bridge = screen.getByText("Hallway Bridge").closest("tr")!;
    expect(within(bridge).getByTestId("node-id-decimal")).toHaveTextContent("(32)");
    await fireEvent.input(screen.getByPlaceholderText("common.search"), { target: { value: "32" } });
    await waitFor(() => expect(screen.queryByText("Kitchen")).toBeNull());
    expect(screen.getByText("Hallway Bridge")).toBeInTheDocument();
  });

  it("finds a bridge by a bridged device's serial number and names its endpoint (#120)", async () => {
    render(Harness, { ui: testUI({ fixtures: ["controller-nodes.200"] }), page: Nodes });
    await screen.findByText("Kitchen");
    expect(screen.queryByTestId("bridged-match-2")).toBeNull();
    await fireEvent.input(screen.getByPlaceholderText("common.search"), { target: { value: "bd-2002" } });
    await waitFor(() => expect(screen.queryByText("Kitchen")).toBeNull());
    const match = screen.getByTestId("bridged-match-2");
    expect(match).toHaveAttribute("href", "#/controller/node/0000000000000020?tab=inventory&endpoint=2");
    expect(match).toHaveTextContent('controller.nodes.bridged_match:{"number":2} · BD-2002 · Desk Lamp');
    expect(screen.queryByTestId("bridged-match-3")).toBeNull();
    // A label finds it too.
    await fireEvent.input(screen.getByPlaceholderText("common.search"), { target: { value: "porch" } });
    await waitFor(() => expect(screen.getByTestId("bridged-match-3")).toBeInTheDocument());
    expect(screen.queryByTestId("bridged-match-2")).toBeNull();
  });

  it("filters by the state a row shows: a sleeping device is under no other", async () => {
    render(Harness, { ui: testUI({ fixtures: ["controller-nodes.200"] }), page: Nodes });
    await screen.findByText("Kitchen");
    const names = ["Kitchen", "Contact Sensor", "Hallway Bridge"];
    const under = async (state: string) => {
      await fireEvent.change(screen.getByLabelText("controller.nodes.filter_connection"), { target: { value: state } });
      return names.filter((n) => screen.queryByText(n));
    };
    expect(await under("connected")).toEqual(["Kitchen", "Hallway Bridge"]);
    // The sensor waits for its next check-in.
    expect(await under("asleep")).toEqual(["Contact Sensor"]);
    for (const state of ["waiting_for_discovery", "reconnecting", "disconnected"]) expect(await under(state), state).toEqual([]);
  });

  it("decommissions after the confirmation and reloads", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200", "controller-node-decommission.204"] });
    render(Harness, { ui, page: Nodes });
    await screen.findByText("Contact Sensor");
    const remove = screen.getAllByText("common.remove");
    // Rows sort by name: Contact Sensor before Kitchen.
    await fireEvent.click(remove[0]);
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.nodes.removed"));
    expect(ui.confirmSpy).toHaveBeenCalled();
    expect(ui.sent.some((s) => s.method === "DELETE" && s.path.endsWith("/controller/nodes/0000000000000012"))).toBe(true);
  });

  // Contract 0.27.0: a node whose removal was interrupted says so and offers
  // the ways out in place of the actions that need its device.
  it("keeps, forgets or removes a node whose removal was interrupted", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200-decommission-unfinished", "controller-node-keep.204", "controller-node-forget.204", "controller-node-decommission.204"] });
    render(Harness, { ui, page: Nodes });
    const row = () => within(screen.getByText("Contact Sensor").closest("tr")!);
    await screen.findByText("Contact Sensor");
    expect(row().getByText("controller.nodes.unfinished")).toHaveAttribute("title", "controller.nodes.unfinished_hint");
    expect(row().queryByText("controller.nodes.interview")).toBeNull();
    const other = within(screen.getByText("Kitchen").closest("tr")!);
    expect(other.queryByText("controller.nodes.unfinished")).toBeNull();
    expect(other.queryByText("controller.nodes.keep")).toBeNull();
    expect(other.queryByText("controller.nodes.forget")).toBeNull();

    await fireEvent.click(row().getByText("controller.nodes.keep"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.nodes.kept"));
    expect(ui.confirmSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(row().getByText("controller.nodes.forget").closest("button")).toBeEnabled());
    await fireEvent.click(row().getByText("controller.nodes.forget"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.nodes.forgotten"));
    expect((ui.confirmSpy.mock.calls[0] as unknown as [{ body: string }])[0].body).toContain("controller.nodes.forget_confirm_body");
    await waitFor(() => expect(row().getByText("common.remove").closest("button")).toBeEnabled());
    await fireEvent.click(row().getByText("common.remove"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.nodes.removed"));
    const sent = ui.sent.filter((s) => s.method !== "GET").map((s) => `${s.method} ${s.path}`);
    expect(sent).toEqual([
      "POST /api/v1/controller/nodes/0000000000000012/keep",
      "POST /api/v1/controller/nodes/0000000000000012/forget",
      "DELETE /api/v1/controller/nodes/0000000000000012",
    ]);
  });

  it("does not forget without the confirmation", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200-decommission-unfinished"], confirm: false });
    render(Harness, { ui, page: Nodes });
    await fireEvent.click(await screen.findByText("controller.nodes.forget"));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
    expect(ui.sent.some((s) => s.method === "POST")).toBe(false);
  });

  // A stored onboarding code goes with the node (0.13.0): the confirmation
  // says so only for a node that has one.
  it("warns of the stored onboarding code only for a node that has one", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200-onboarding"], confirm: false });
    render(Harness, { ui, page: Nodes });
    await screen.findByText("Kitchen");
    const bodies = async (row: string) => {
      ui.confirmSpy.mockClear();
      const tr = screen.getByText(row).closest("tr")!;
      await fireEvent.click(within(tr).getByText("common.remove"));
      return (ui.confirmSpy.mock.calls[0] as unknown as [{ body: string }])[0].body;
    };
    expect(await bodies("Contact Sensor")).toContain("controller.nodes.remove_confirm_code");
    expect(await bodies("Kitchen")).not.toContain("controller.nodes.remove_confirm_code");
    cleanup();
    const plain = testUI({ fixtures: ["controller-nodes.200"], confirm: false });
    render(Harness, { ui: plain, page: Nodes });
    await screen.findByText("Contact Sensor");
    await fireEvent.click(within(screen.getByText("Contact Sensor").closest("tr")!).getByText("common.remove"));
    expect((plain.confirmSpy.mock.calls[0] as unknown as [{ body: string }])[0].body).not.toContain("remove_confirm_code");
  });

  it("interviews a node", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200", "controller-node-interview.204"] });
    render(Harness, { ui, page: Nodes });
    await screen.findByText("Kitchen");
    await fireEvent.click(within(screen.getByText("Kitchen").closest("tr")!).getByText("controller.nodes.interview"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.nodes.interviewed"));
  });
});

describe("Controller Nodes — busy per node", () => {
  it("keeps a node's actions disabled while its call runs, whatever else runs", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200"] });
    const held: Record<string, () => void> = {};
    const calls: string[] = [];
    ui.client.interviewNode = (id: string) => {
      calls.push(id);
      return new Promise<void>((resolve) => (held[id] = resolve));
    };
    render(Harness, { ui, page: Nodes });
    await screen.findByText("Kitchen");
    const buttons = () => screen.getAllByRole("button", { name: "controller.nodes.interview" });
    await fireEvent.click(buttons()[0]);
    await fireEvent.click(buttons()[1]);
    await fireEvent.click(buttons()[0]);
    expect(calls).toHaveLength(2);
    expect(new Set(calls).size).toBe(2);
  });
});

describe("a node row opens the node through the host's routes", () => {
  it("follows the host's controllerNode route, not a hash built from it", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200"] });
    ui.routes = { ...ui.routes, controllerNode: "/app/controller/node/" };
    const follow = vi.fn();
    location.hash = "";
    render(Harness, { ui, page: Nodes, pageProps: { follow } });
    await fireEvent.click(await screen.findByText("Kitchen"));
    expect(location.hash).toBe("");
    expect(follow).toHaveBeenCalledWith("/app/controller/node/0000000000000011");
  });

  it("without a follow, the default routes still lead to the node's hash", async () => {
    location.hash = "";
    render(Harness, { ui: testUI({ fixtures: ["controller-nodes.200"] }), page: Nodes });
    await fireEvent.click(await screen.findByText("Kitchen"));
    await waitFor(() => expect(location.hash).toBe("#/controller/node/0000000000000011"));
  });
});

describe("Controller Nodes — rename (issue #115)", () => {
  it("opens the dialog from a row without opening the node, writes the label and reloads the list", async () => {
    const follow = vi.fn();
    const ui = testUI({ fixtures: ["controller-nodes.200", "controller-node-attribute-write.200"] });
    render(Harness, { ui, page: Nodes, pageProps: { follow } });
    await screen.findByText("Kitchen");
    const row = screen.getByText("Kitchen").closest("tr")!;
    await fireEvent.click(within(row).getByTestId("node-rename"));
    expect(follow).not.toHaveBeenCalled();
    const input = (await screen.findByTestId("rename-label")) as HTMLInputElement;
    expect(input.value).toBe("Kitchen");
    await fireEvent.input(input, { target: { value: "Hall" } });
    const before = ui.sent.filter((s) => s.method === "GET" && s.path.endsWith("/controller/nodes")).length;
    await fireEvent.click(screen.getByTestId("rename-save"));
    await waitFor(() => expect(screen.queryByTestId("rename-dialog")).toBeNull());
    const writes = ui.sent.filter((s) => s.method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe("/api/v1/controller/nodes/0000000000000011/attributes");
    expect(writes[0].body).toEqual({ endpoint: 0, cluster_hex: "0x0028", attribute_hex: "0x0005", value: "Hall" });
    expect(ui.sent.filter((s) => s.method === "GET" && s.path.endsWith("/controller/nodes")).length).toBe(before + 1);
  });
});
