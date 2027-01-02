// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// What the stores follow while events keep coming.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { body, testUI, type TestUI } from "../test/support";
import type { ControllerStreamEvent } from "./api/stream";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const A = "0000000000000011";
const B = "0000000000000012";
const nodeEvent = (id: string, type = "node_updated") => ({ type, data: { node_id_hex: id } }) as ControllerStreamEvent;

/** The controller's list and status answer after ms. */
function slow(ui: TestUI, ms: number) {
  for (const k of ["controllerNodes", "controllerStatus"] as const) {
    const f = ui.client[k] as () => Promise<never>;
    ui.client[k] = async () => {
      const r = await f();
      await new Promise((ok) => setTimeout(ok, ms));
      return r;
    };
  }
}

describe("a node of the controller", () => {
  const ui = () => testUI({ fixtures: ["controller-status.200", "controller-nodes.200"] });

  it("moves its own epoch, whatever event follows at once", () => {
    const { controller } = ui();
    const [a, b] = [controller.nodeEpoch(A), controller.nodeEpoch(B)];
    controller.applyEvent(nodeEvent(A));
    controller.applyEvent(nodeEvent(B));
    controller.applyEvent(nodeEvent(B));
    expect([controller.nodeEpoch(A) - a, controller.nodeEpoch(B) - b]).toEqual([1, 2]);
    expect(controller.nodeEpoch("11")).toBe(controller.nodeEpoch(A));
    controller.close();
  });

  it("moves it after a gap, which may have hidden its events", () => {
    const { controller } = ui();
    const [a, gap] = [controller.nodeEpoch(A), controller.gapEpoch];
    controller.applyEvent(nodeEvent(A));
    expect(controller.gapEpoch).toBe(gap);
    controller.resync();
    expect([controller.nodeEpoch(A) - a, controller.gapEpoch - gap]).toEqual([2, 1]);
    controller.close();
  });
});

describe("events without a pause", () => {
  for (const ms of [20, 400, 1500]) {
    it(`the controller's node list follows, answers after ${ms} ms, and is read one at a time`, async () => {
      const ui = testUI({ fixtures: ["controller-status.200", "controller-nodes.200"] });
      await ui.controller.loadStatus();
      slow(ui, ms);
      ui.sent.length = 0;
      for (let t = 0; t < 20_000; t += 25) {
        ui.controller.applyEvent(nodeEvent(A));
        await vi.advanceTimersByTimeAsync(25);
      }
      expect(ui.controller.nodes.length).toBeGreaterThan(0);
      const reads = ui.sent.filter((s) => s.path.endsWith("/controller/nodes")).length;
      expect(reads).toBeGreaterThan(5);
      expect(reads).toBeLessThanOrEqual(21);
      ui.controller.close();
    });
  }

  it("the controller's graph, diagnostics and update queue follow", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-nodes.200", "controller-updates.200"] });
    const { graphEpoch, diagnosticEpoch } = ui.controller;
    for (let t = 0; t < 5000; t += 100) {
      for (const type of ["topology_changed", "controller_diagnostic_event"]) ui.controller.applyEvent({ type, data: {} } as ControllerStreamEvent);
      ui.controller.applyEvent({ type: "update", data: { update_kind: "status", node_id_hex: A } } as ControllerStreamEvent);
      await vi.advanceTimersByTimeAsync(100);
    }
    for (const n of [ui.controller.graphEpoch - graphEpoch, ui.controller.diagnosticEpoch - diagnosticEpoch, ui.sent.length]) {
      expect(n).toBeGreaterThan(2);
      expect(n).toBeLessThanOrEqual(6);
    }
    expect(ui.controller.updates).not.toBeNull();
    ui.controller.close();
  });

  it("the selection and the node's graph follow", async () => {
    const ui = testUI({ fixtures: ["node-exposure-schema.200", "node-exposure.200"] });
    const { graphEpoch } = ui.node;
    for (let t = 0; t < 5000; t += 100) {
      ui.node.applyEvent({ type: "exposure_changed", data: {} } as never);
      ui.node.applyEvent({ type: "subscriptions_changed", data: {} } as never);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(ui.node.items.length).toBeGreaterThan(0);
    expect(ui.node.graphEpoch - graphEpoch).toBeGreaterThan(2);
    ui.node.close();
  });
});

describe("a bridged device goes or returns", () => {
  const changed = (cluster_hex: string, attributes: string[]) => ({ type: "attribute_changed", data: { endpoint: 3, cluster_hex, attributes } }) as const;

  it("moves the endpoint list and the graph, once per burst", async () => {
    const { node } = testUI();
    const { topologyEpoch, graphEpoch } = node;
    node.applyEvent(changed("0x0039", ["0x0005", "0x0011"]));
    node.applyEvent(changed("0x0039", ["0x0011"]));
    await vi.advanceTimersByTimeAsync(500);
    expect([node.topologyEpoch - topologyEpoch, node.graphEpoch - graphEpoch]).toEqual([1, 1]);
    node.close();
  });

  it("any other attribute moves only its endpoint", async () => {
    const { node } = testUI();
    const { topologyEpoch, graphEpoch } = node;
    node.applyEvent(changed("0x0039", ["0x0005"]));
    node.applyEvent(changed("0x0006", ["0x0011"]));
    await vi.advanceTimersByTimeAsync(500);
    expect([node.topologyEpoch - topologyEpoch, node.graphEpoch - graphEpoch, node.attributeEpoch(3)]).toEqual([0, 0, 1]);
    node.close();
  });
});

it("a pairing that succeeded on a node since erased is no success of the new one", async () => {
  const ui = testUI({ fixtures: ["node-fabrics.200"], answers: { "GET /node/status": { status: 200, body: { ...body<object>("node-status.200"), fabric_count: 1 } } } });
  await ui.node.loadStatus();
  ui.node.applyEvent({ type: "fabric_added", data: { fabric_index: 1, label: "Home" } });
  ui.node.resync();
  await vi.advanceTimersByTimeAsync(10);
  expect(ui.node.commissioning.phase).toBe("success");
  ui.answer("GET /node/status", { status: 200, body: { ...body<object>("node-status.200"), fabric_count: 0, commissioning_window_open: false } });
  ui.node.resync();
  await vi.advanceTimersByTimeAsync(10);
  expect(ui.node.commissioning.phase).toBe("idle");
  ui.node.close();
});
