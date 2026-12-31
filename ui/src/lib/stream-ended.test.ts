// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The server ends the stream of a client that fell behind (0.30.0). The
// shipped client opens it again and reads what the events in between would
// have told, over the fetch streams the pages really use.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureFetch } from "../test/support";
import { createClient, type LogRecord } from "./api/client";
import { createFabricUI, type FabricUI } from "./context";
import { appendRecord } from "./pages/operation/log";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A context whose streams stay open until end(path); every other request is answered by the fixtures or records. */
function serve(names: string[], records: () => LogRecord[] = () => []) {
  const ff = fixtureFetch(names);
  const open = new Map<string, ReadableStreamDefaultController<Uint8Array>>();
  const opened: string[] = [];
  const client = createClient("/api/v1", async (url, init) => {
    const path = url.replace("/api/v1", "");
    if (path.endsWith("/stream")) {
      opened.push(path);
      const stream = new ReadableStream<Uint8Array>({ start: (c) => void open.set(path, c) });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    if (path.startsWith("/operation/log?")) {
      ff.sent.push({ method: "GET", path: url, headers: {} });
      const limit = Number(new URL(url, "http://x").searchParams.get("limit"));
      return new Response(JSON.stringify({ records: records().slice(-limit) }), { status: 200 });
    }
    return ff.fetch(url, init);
  });
  const ui: FabricUI = createFabricUI({ client });
  const settle = () => vi.advanceTimersByTimeAsync(20);
  return {
    ui,
    opened,
    settle,
    /** The requests from here on, once the stream was ended and opened again. */
    async end(path: string) {
      await settle();
      const before = ff.sent.length;
      open.get(path)!.close();
      await vi.advanceTimersByTimeAsync(1500);
      return ff.sent.slice(before).map((s) => s.path.replace("/api/v1", ""));
    },
  };
}

const rec = (seq: number, time = "2026-11-18T12:00:00Z"): LogRecord => ({ seq, time, level: "info", msg: `m${seq}`, attrs: {} });

describe("a stream the server ended", () => {
  it("node store: opens again and reads the status and the fabrics", async () => {
    const s = serve(["node-status.200", "node-fabrics.200"]);
    await s.ui.node.loadStatus();
    s.ui.node.connect();
    const { graphEpoch, topologyEpoch, diagnosticEpoch, reportEpoch } = s.ui.node;
    const read = await s.end("/node/stream");
    expect(s.opened).toEqual(["/node/stream", "/node/stream"]);
    expect(read).toEqual(expect.arrayContaining(["/node/status", "/node/fabrics"]));
    for (const [k, v] of Object.entries({ graphEpoch, topologyEpoch, diagnosticEpoch, reportEpoch })) expect(s.ui.node[k as "graphEpoch"], k).toBe(v + 1);
    s.ui.node.close();
  });

  it("controller store: opens again and reads the status and the nodes; every page that follows an epoch reloads", async () => {
    const s = serve(["controller-status.200", "controller-nodes.200", "controller-updates.200"]);
    await s.ui.controller.loadStatus();
    await s.ui.controller.loadUpdates();
    s.ui.controller.connect();
    const { revision, nodeSetEpoch, graphEpoch, diagnosticEpoch, reportEpoch } = s.ui.controller;
    const read = await s.end("/controller/stream");
    expect(s.opened).toEqual(["/controller/stream", "/controller/stream"]);
    expect(read).toEqual(expect.arrayContaining(["/controller/status", "/controller/nodes", "/controller/updates"]));
    for (const [k, v] of Object.entries({ revision, nodeSetEpoch, graphEpoch, diagnosticEpoch, reportEpoch })) expect(s.ui.controller[k as "revision"], k).toBeGreaterThan(v);
    s.ui.controller.close();
  });

  it("log: opens again and delivers every record the ring kept meanwhile", async () => {
    const ring = Array.from({ length: 1200 }, (_, i) => rec(i + 1));
    const s = serve([], () => ring);
    const got: number[] = [];
    const close = s.ui.subscribeLog((r) => got.push(r.seq));
    await s.end("/operation/log/stream");
    expect(s.opened).toHaveLength(2);
    expect(got).toEqual(ring.map((r) => r.seq));
    close();
  });
});

describe("a record filled in late", () => {
  it("keeps the records there are, however many digits its time has", () => {
    const held = [rec(1, "2026-11-18T12:00:00Z"), rec(3, "2026-11-18T12:00:01.5Z")];
    expect(appendRecord(held, rec(2, "2026-11-18T12:00:01Z")).map((r) => r.seq)).toEqual([1, 2, 3]);
  });
});
