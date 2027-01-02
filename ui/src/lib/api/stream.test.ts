// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import fs from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it, vi } from "vitest";
import { STREAM_EVENTS, subscribeStream, type EventSourceLike, type StreamEvent } from "./stream";

class FakeSource implements EventSourceLike {
  listeners = new Map<string, (ev: MessageEvent) => void>();
  closed = false;
  readyState = 0;
  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.listeners.set(type, fn);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: string) {
    this.listeners.get(type)?.({ data } as MessageEvent);
  }
}

describe("subscribeStream", () => {
  it("delivers the contract's event types with their JSON payloads and closes", () => {
    const src = new FakeSource();
    const got: StreamEvent[] = [];
    const open = vi.fn(() => src);
    const close = subscribeStream("/api/v1/node/stream", (ev) => got.push(ev), open);
    expect(open).toHaveBeenCalledWith("/api/v1/node/stream");
    expect([...src.listeners.keys()]).toEqual([...STREAM_EVENTS, "stream_check", "open", "error"]);
    src.emit("fabric_added", '{"fabric_index":3,"label":"Home"}');
    src.emit("exposure_changed", "not json");
    src.emit("window_closed", "{}");
    src.emit("surface_changed", '{"endpoints":["lamp-1"]}');
    src.emit("session_opened", '{"session_id":17,"subscriptions":0}');
    src.emit("subscriptions_changed", '{"session_id":17,"subscriptions":2}');
    src.emit("attribute_changed", '{"endpoint":2,"cluster_hex":"0x0006","attributes":["0x0000"]}');
    src.emit("health_sample", '{"healthy":false,"note":"listener closed","sampled_at":"2026-10-25T12:00:00Z"}');
    src.emit("diagnostic_event", '{"at":"2026-10-25T12:00:00Z","kind":"session","severity":"info","message":"m"}');
    expect(got).toEqual([
      { type: "fabric_added", data: { fabric_index: 3, label: "Home" } },
      { type: "window_closed", data: {} },
      { type: "surface_changed", data: { endpoints: ["lamp-1"] } },
      { type: "session_opened", data: { session_id: 17, subscriptions: 0 } },
      { type: "subscriptions_changed", data: { session_id: 17, subscriptions: 2 } },
      { type: "attribute_changed", data: { endpoint: 2, cluster_hex: "0x0006", attributes: ["0x0000"] } },
      { type: "health_sample", data: { healthy: false, note: "listener closed", sampled_at: "2026-10-25T12:00:00Z" } },
      { type: "diagnostic_event", data: { at: "2026-10-25T12:00:00Z", kind: "session", severity: "info", message: "m" } },
    ]);
    close();
    expect(src.closed).toBe(true);
  });
});

describe("subscribeControllerStream", () => {
  it("delivers the controller stream's event types and closes", async () => {
    const { CONTROLLER_STREAM_EVENTS, subscribeControllerStream } = await import("./stream");
    const src = new FakeSource();
    const got: unknown[] = [];
    const close = subscribeControllerStream("/api/v1/controller/stream", (ev) => got.push(ev), () => src);
    expect([...src.listeners.keys()]).toEqual([...CONTROLLER_STREAM_EVENTS, "stream_check", "open", "error"]);
    src.emit("connection", '{"node_id_hex":"0000000000000011","connection":"disconnected"}');
    src.emit("node_added", "broken");
    src.emit("topology_changed", "{}");
    src.emit("link_progress", '{"operation":"page-0001","phase":"step","step":"await_wake","node_id_hex":"0000000000000021","remaining_seconds":120}');
    expect(got).toEqual([
      { type: "connection", data: { node_id_hex: "0000000000000011", connection: "disconnected" } },
      { type: "topology_changed", data: {} },
      { type: "link_progress", data: { operation: "page-0001", phase: "step", step: "await_wake", node_id_hex: "0000000000000021", remaining_seconds: 120 } },
    ]);
    close();
    expect(src.closed).toBe(true);
  });
});

describe("subscribeLogStream", () => {
  it("delivers log_record payloads, skips what is not JSON and closes", async () => {
    const { subscribeLogStream } = await import("./stream");
    const src = new FakeSource();
    const got: unknown[] = [];
    const close = subscribeLogStream("/api/v1/operation/log/stream", (r) => got.push(r), () => src);
    expect([...src.listeners.keys()]).toEqual(["log_record", "stream_check", "open", "error"]);
    src.emit("log_record", '{"seq":5,"level":"warn","msg":"m","attrs":{},"time":"2026-10-25T12:00:00Z"}');
    src.emit("log_record", "broken");
    expect(got).toEqual([{ seq: 5, level: "warn", msg: "m", attrs: {}, time: "2026-10-25T12:00:00Z" }]);
    close();
    expect(src.closed).toBe(true);
  });
});

describe("the events of the contract (x-events)", () => {
  it("are the ones the subscriptions listen for, and the other way round", async () => {
    const { CONTROLLER_STREAM_EVENTS } = await import("./stream");
    const spec = load(fs.readFileSync(path.resolve(process.cwd(), "../contract/openapi.yaml"), "utf8")) as {
      paths: Record<string, { get?: { "x-events"?: string[] } }>;
    };
    const named = Object.entries(spec.paths).flatMap(([p, ops]) => (ops.get?.["x-events"] ? [[p, [...ops.get["x-events"]].sort()] as const] : []));
    const known = (p: string) => ["stream_check", ...of(p)];
    const of = (p: string) => (p.startsWith("/operation/") ? ["log_record"] : p.startsWith("/controller/") ? [...CONTROLLER_STREAM_EVENTS] : [...STREAM_EVENTS]);
    expect(named.length).toBeGreaterThan(3);
    for (const [p, events] of named) expect(known(p).sort(), p).toEqual(events);
  });
});
