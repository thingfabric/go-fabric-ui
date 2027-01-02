// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// Ported from openccu-loom assets/ui/src/routes/matter/MatterFabrics.test.ts
// and MatterMaintenance.test.ts at b40b289a, on the contract fixtures.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, testUI } from "../../../test/support";
import type { FabricList } from "../../api/client";
import Fabrics from "./Fabrics.svelte";

afterEach(cleanup);

function renderWith(fabrics: FabricList["fabrics"] | null, extra: Parameters<typeof testUI>[0] = {}) {
  const ui = testUI({
    fixtures: ["node-fabrics.200", "node-status.200"],
    ...extra,
    answers: { ...(fabrics ? { "GET /node/fabrics": { status: 200, body: { fabrics } } } : {}), ...extra.answers },
  });
  render(Harness, { ui, page: Fabrics });
  return ui;
}

const fixtureFabrics = () => body<FabricList>("node-fabrics.200").fabrics;

describe("Fabrics — node id column", () => {
  it("renders the node id as padded hex, not a decimal behind a 0x", async () => {
    renderWith(null);
    expect(await screen.findByText("0xB2C3D4E5F6071829")).toBeInTheDocument();
    expect(screen.getByText("0x0000000000000042")).toBeInTheDocument();
  });

  it("marks a node id that arrived rounded because only the numeric field was served", async () => {
    const [f] = fixtureFabrics();
    renderWith([{ ...f, node_id_hex: "", node_id: 2 ** 60 }]);
    expect(await screen.findByText("node.fabrics.node_id_rounded")).toBeInTheDocument();
  });

  it("does not mark an id that fits the transported precision", async () => {
    const [f] = fixtureFabrics();
    renderWith([{ ...f, node_id_hex: "", node_id: 66 }]);
    expect(await screen.findByText("0x0000000000000042")).toBeInTheDocument();
    expect(screen.queryByText("node.fabrics.node_id_rounded")).toBeNull();
  });

  it("renders a large id from the hex field and does not flag it", async () => {
    renderWith(null);
    await screen.findByText("0xB2C3D4E5F6071829");
    expect(screen.queryByText("node.fabrics.node_id_rounded")).toBeNull();
  });
});

describe("Fabrics — vendor column", () => {
  it("renders the name the server supplies", async () => {
    renderWith(null);
    const names = fixtureFabrics().map((f) => f.vendor_name);
    for (const n of names) expect(await screen.findByText(n)).toBeInTheDocument();
  });

  it("falls back to the raw id when the server sends no name", async () => {
    const [f] = fixtureFabrics();
    renderWith([{ ...f, vendor_name: "", vendor_id: 0xfff1 }]);
    expect(await screen.findByText("0xFFF1")).toBeInTheDocument();
  });
});

describe("Fabrics — adding a controller", () => {
  it("sends the operator to the pairing page instead of opening a second window here", async () => {
    renderWith(null);
    expect(await screen.findByTestId("share-link")).toHaveAttribute("href", "#/node/pair");
  });
});

describe("Fabrics — removing one", () => {
  it("asks, removes it through the client and reloads", async () => {
    const ui = renderWith(null, { fixtures: ["node-fabrics.200", "node-status.200", "node-fabric-remove.204"] });
    await screen.findByText("0x0000000000000042");
    const buttons = screen.getAllByRole("button", { name: "common.remove" });
    await fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(ui.sent.some((s) => s.method === "DELETE")).toBe(true));
    expect(ui.confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("node.fabric.unpaired"));
  });
});

describe("Fabrics — maintenance actions", () => {
  it("reassembles without asking, because nothing is lost by it", async () => {
    const ui = renderWith(null, { fixtures: ["node-fabrics.200", "node-status.200", "node-maintenance-reassemble.204"] });
    await fireEvent.click(await screen.findByText("node.maint.reassemble"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("node.maint.reassemble_done"));
    expect(ui.confirmSpy).not.toHaveBeenCalled();
  });

  it("surfaces a failed reassembly instead of reporting success", async () => {
    const ui = renderWith(null, { fixtures: ["node-fabrics.200", "node-status.200", "node-maintenance-reassemble.503"] });
    await fireEvent.click(await screen.findByText("node.maint.reassemble"));
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalled());
    expect(ui.toastSpy.success).not.toHaveBeenCalled();
  });

  it("does not remove any pairing when the confirm dialog is declined", async () => {
    const ui = renderWith(null, { confirm: false });
    await fireEvent.click(await screen.findByText("node.maint.reset"));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
    expect(ui.sent.some((s) => s.path.endsWith("/factory-reset"))).toBe(false);
  });

  it("asks destructively and removes every pairing once confirmed", async () => {
    const ui = renderWith(null, { fixtures: ["node-fabrics.200", "node-status.200", "node-maintenance-factory-reset.204"] });
    await fireEvent.click(await screen.findByText("node.maint.reset"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("node.maint.reset_done"));
    expect(ui.confirmSpy).toHaveBeenCalledWith(expect.objectContaining({ destructive: true, title: "node.maint.reset_confirm" }));
    expect(ui.sent.find((s) => s.path.endsWith("/factory-reset"))?.body).toEqual({ confirm: "remove-all-fabrics" });
  });

  it("surfaces a partial reset, which leaves the node paired to something", async () => {
    const ui = renderWith(null, {
      answers: {
        "POST /node/maintenance/factory-reset": {
          status: 500,
          body: { type: "x", title: "Factory reset incomplete: removed 1 of 2 fabrics", status: 500, code: "internal" },
        },
      },
    });
    await fireEvent.click(await screen.findByText("node.maint.reset"));
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledWith("Factory reset incomplete: removed 1 of 2 fabrics"));
  });
});

describe("Fabrics — erasing the node (0.7.0)", () => {
  it("offers no erase when the host wires none", async () => {
    const ui = renderWith(null);
    await ui.node.loadStatus();
    await screen.findByText("0x0000000000000042");
    expect(screen.queryByTestId("node-erase")).toBeNull();
  });

  it("asks twice with the fabric count, erases and waits for the node", async () => {
    const ui = testUI({ fixtures: ["node-fabrics.200", "node-status.200-attestation", "node-maintenance-erase.204"] });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Fabrics });
    await fireEvent.click(await screen.findByTestId("node-erase"));
    await waitFor(() => expect(ui.sent.some((s) => s.path === "/api/v1/node/maintenance/erase")).toBe(true));
    expect(ui.confirmSpy).toHaveBeenCalledTimes(2);
    expect(ui.confirmSpy).toHaveBeenNthCalledWith(1, expect.objectContaining({ destructive: true, body: expect.stringContaining('"count":2') }));
    expect(ui.sent.find((s) => s.path === "/api/v1/node/maintenance/erase")?.body).toEqual({ confirm: "erase-node" });
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    expect(await screen.findByTestId("node-erased")).toHaveTextContent("node.maint.erase_waiting");
  });

  it("says that a failed erase may be half done, and reads the state again", async () => {
    const ui = testUI({ fixtures: ["node-fabrics.200", "node-status.200-attestation"], answers: { "POST /node/maintenance/erase": { status: 500, body: { title: "Internal", detail: "disk full", code: "internal" } } } });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Fabrics });
    const gap = ui.node.gapEpoch;
    await fireEvent.click(await screen.findByTestId("node-erase"));
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledWith("disk full node.maint.erase_unfinished"));
    expect(ui.node.gapEpoch).toBe(gap + 1);
    expect(screen.queryByTestId("node-erased")).toBeNull();
  });

  it("says nothing of a half done erase when the server refused to begin it", async () => {
    const ui = testUI({ fixtures: ["node-fabrics.200", "node-status.200-attestation"], answers: { "POST /node/maintenance/erase": { status: 403, body: { title: "Admin rights required", detail: "not allowed", code: "forbidden" } } } });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Fabrics });
    await fireEvent.click(await screen.findByTestId("node-erase"));
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledTimes(1));
    expect(ui.toastSpy.error).toHaveBeenCalledWith("not allowed");
  });

  it("erases nothing when the second confirmation is declined", async () => {
    const ui = testUI({ fixtures: ["node-fabrics.200", "node-status.200-attestation"] });
    let n = 0;
    ui.confirmSpy.mockImplementation(async () => ++n === 1);
    await ui.node.loadStatus();
    render(Harness, { ui, page: Fabrics });
    await fireEvent.click(await screen.findByTestId("node-erase"));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(2));
    expect(ui.sent.some((s) => s.path === "/api/v1/node/maintenance/erase")).toBe(false);
  });
});

describe("Fabrics — an erase under an open Pair flow", () => {
  // The erase ends the node the stream and the pairing flow were about:
  // the flow's codes go at the erase's answer, and once the new node
  // answers the page resyncs as after a gap in the stream.
  it("drops the erased node's codes at once and resyncs when the node answers", async () => {
    const ui = testUI({ fixtures: ["node-fabrics.200", "node-status.200-attestation", "node-maintenance-erase.204", "node-pairing-window.200"] });
    await ui.node.loadStatus();
    await ui.node.openWindow(300);
    expect(ui.node.commissioning.window).not.toBeNull();
    render(Harness, { ui, page: Fabrics });
    const epoch = ui.node.graphEpoch;
    await fireEvent.click(await screen.findByTestId("node-erase"));
    await screen.findByTestId("node-erased");
    expect(ui.node.commissioning).toMatchObject({ phase: "idle", window: null });
    await waitFor(() => expect(screen.queryByTestId("node-erased")).toBeNull(), { timeout: 4000 });
    await waitFor(() => expect(ui.node.graphEpoch).toBe(epoch + 1));
  });
});

describe("Fabrics — admin rights", () => {
  it("shows the admin notice and no remove or maintenance control without admin rights (0.10.0)", async () => {
    const st = body<Record<string, unknown>>("node-status.200");
    const ui = testUI({ fixtures: ["node-fabrics.200"], answers: { "GET /node/status": { status: 200, body: { ...st, admin: false, csrf_token: undefined, erase: true } } } });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Fabrics });
    expect(await screen.findByTestId("denied")).toHaveAttribute("data-code", "forbidden");
    expect(screen.queryByText("0xB2C3D4E5F6071829")).toBeNull();
    expect(screen.queryByRole("button", { name: "common.remove" })).toBeNull();
    expect(screen.queryByText("node.maint.reassemble")).toBeNull();
    expect(screen.queryByText("node.maint.reset")).toBeNull();
    expect(screen.queryByTestId("node-erase")).toBeNull();
  });
});

describe("Fabrics — Remove busy state", () => {
  it("sends one DELETE for two clicks on Remove", async () => {
    const ui = testUI({ fixtures: ["node-fabrics.200", "node-status.200"], answers: { "DELETE /node/fabrics/1": { status: 204 } } });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Fabrics });
    await screen.findByText("0xB2C3D4E5F6071829");
    const button = screen.getAllByRole("button", { name: "common.remove" })[0];
    await fireEvent.click(button);
    await fireEvent.click(button);
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(ui.sent.filter((s) => s.method === "DELETE")).toHaveLength(1);
    expect(ui.confirmSpy).toHaveBeenCalledTimes(1);
  });
});

describe("the not-in-effect notice after a reassemble", () => {
  it("goes when the node is reassembled from the Fabrics page", async () => {
    const ui = testUI({
      fixtures: ["node-status.200", "node-exposure-schema.200", "node-exposure.200", "node-fabrics.200", "node-maintenance-reassemble.204"],
      answers: { "PUT /node/exposure": { status: 200, body: { applied: 1, reassembled: false } } },
    });
    await ui.node.loadStatus();
    await ui.node.loadExposure();
    const item = ui.node.items[0];
    ui.node.markDirty(item, { enabled: !item.enabled });
    await ui.node.saveBulk();
    expect(ui.node.exposureNotInEffect).toBe(true);
    render(Harness, { ui, page: Fabrics });
    await fireEvent.click(await screen.findByText("node.maint.reassemble"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("node.maint.reassemble_done"));
    // The rebuild succeeded: the stored selection is in effect now.
    expect(ui.node.exposureNotInEffect).toBe(false);
  });

  // The other-tab path: another tab's apply (or the host) rebuilt the
  // node; endpoints_changed, published only after a reassemble returned
  // nil, is the sign of that rebuild. exposure_changed alone is not, and
  // neither is surface_changed.
  for (const [type, cleared] of [
    ["endpoints_changed", true],
    ["surface_changed", false],
  ] as const) {
    it(`${cleared ? "goes" : "stays"} on the stream's ${type}`, async () => {
      const ui = testUI({
        fixtures: ["node-status.200", "node-exposure-schema.200", "node-exposure.200"],
        answers: { "PUT /node/exposure": { status: 200, body: { applied: 1, reassembled: false } } },
      });
      await ui.node.loadExposure();
      const item = ui.node.items[0];
      ui.node.markDirty(item, { enabled: !item.enabled });
      await ui.node.saveBulk();
      ui.node.applyEvent({ type: "exposure_changed", data: {} } as never);
      expect(ui.node.exposureNotInEffect).toBe(true);
      ui.node.applyEvent({ type, data: { endpoints: ["1"] } } as never);
      expect(ui.node.exposureNotInEffect).toBe(!cleared);
    });
  }

  it("stays when the reassemble fails", async () => {
    const ui = testUI({
      fixtures: ["node-status.200", "node-exposure-schema.200", "node-exposure.200", "node-fabrics.200"],
      answers: {
        "PUT /node/exposure": { status: 200, body: { applied: 1, reassembled: false } },
        "POST /node/maintenance/reassemble": { status: 500, body: { code: "internal", title: "boom", status: 500, type: "x" } },
      },
    });
    await ui.node.loadStatus();
    await ui.node.loadExposure();
    const item = ui.node.items[0];
    ui.node.markDirty(item, { enabled: !item.enabled });
    await ui.node.saveBulk();
    render(Harness, { ui, page: Fabrics });
    await fireEvent.click(await screen.findByText("node.maint.reassemble"));
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalled());
    expect(ui.node.exposureNotInEffect).toBe(true);
  });
});

describe("the erase poll ends with the page", () => {
  it("a page destroyed while the poll's status read is in flight polls no more", async () => {
    const ui = testUI({ fixtures: ["node-fabrics.200", "node-status.200-attestation", "node-maintenance-erase.204"] });
    await ui.node.loadStatus();
    const view = render(Harness, { ui, page: Fabrics });
    await fireEvent.click(await screen.findByTestId("node-erase"));
    expect(await screen.findByTestId("node-erased")).toBeInTheDocument();
    let fail!: () => void;
    let reads = 0;
    ui.client.status = () => {
      reads++;
      return new Promise((_res, rej) => (fail = () => rej(new TypeError("Failed to fetch"))));
    };
    await waitFor(() => expect(reads).toBe(1), { timeout: 3000 });
    view.unmount();
    fail();
    await new Promise((r) => setTimeout(r, 2300));
    expect(reads).toBe(1);
  }, 10_000);
});
