// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The stores over a connection that fails: what they keep, what they read
// again until it is read, and what they say of it. The right that is missing
// for a moment, and a node that was deleted.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { body } from "../test/support";
import { createClient, type LogRecord, type Status } from "./api/client";
import type { StreamState } from "./api/stream";
import { createFabricUI } from "./context";
import { createNodeStore } from "./store.svelte";

const enc = new TextEncoder();
let hidden = false;
beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
});
afterEach(() => vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const problem = (status: number, code: string) => json({ type: "about:blank", title: code, status, code }, status);

const FIXTURES: Record<string, string> = {
  "/node/status": "node-status.200",
  "/node/fabrics": "node-fabrics.200",
  "/node/exposure/schema": "node-exposure-schema.200",
  "/node/exposure": "node-exposure.200",
  "/nodes": "nodes-list.200",
  "/controller/status": "controller-status.200",
  "/controller/nodes": "controller-nodes.200",
  "/controller/updates": "controller-updates.200",
  "/controller/credentials": "controller-credentials.200",
};

/** A server whose connection, reads and streams fail as the test says. */
function server(opts: { subscribe?: boolean; secret?: boolean } = {}) {
  const s = {
    /** up: answers; down: refused; hang: no answer at all. */
    net: "up" as "up" | "down" | "hang",
    admin: true as boolean | "refused",
    /** The status of a stream's answer, by path. */
    stream: {} as Record<string, number>,
    fail: new Map<string, () => Response>(),
    sent: [] as string[],
    opens: [] as string[],
    ends: new Map<string, () => void>(),
  };
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/v1", "").replace(/^\/nodes\/[^/]+/, "/node");
    const isStream = path.endsWith("/stream");
    (isStream ? s.opens : s.sent).push(path);
    if (s.net === "down") throw new TypeError("network");
    if (s.net === "hang") return new Promise<Response>((_, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))));
    if (isStream) {
      if (s.stream[path]) return problem(s.stream[path], s.stream[path] === 403 ? "forbidden" : "not_found");
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode(": connected\n\n"));
          const beat = setInterval(() => c.enqueue(enc.encode(": heartbeat\n\n")), 15_000);
          const over = () => clearInterval(beat);
          init?.signal?.addEventListener("abort", over);
          s.ends.set(path, () => (over(), c.close()));
        },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    const failing = s.fail.get(path);
    if (failing) return failing();
    if (path.endsWith("/status")) {
      if (s.admin === "refused") return problem(403, "forbidden");
      return json({ ...body<Status>(FIXTURES[path]), csrf_token: undefined, admin: s.admin, admin_secret: opts.secret });
    }
    return FIXTURES[path] ? json(body(FIXTURES[path])) : problem(404, "not_found");
  };
  const client = createClient("/api/v1", fetchImpl);
  const toast = { info: vi.fn(), success: vi.fn(), error: vi.fn() };
  const host = { node: {} as { resync?: () => void; state?: (x: StreamState) => void }, controller: {} as { resync?: () => void; state?: (x: StreamState) => void } };
  const ui = createFabricUI({
    client,
    t: (k) => k,
    toast,
    ...(opts.subscribe && {
      subscribe: (_f, resync, state) => ((host.node = { resync, state }), () => {}),
      subscribeController: (_f, resync, state) => ((host.controller = { resync, state }), () => {}),
    }),
  });
  const count = (path: string) => s.sent.filter((p) => p === path).length;
  return { s, ui, client, toast, host, count, fetchImpl, close: () => (ui.node.close(), ui.controller.close()) };
}
const gateway = () => new Response("<html>bad gateway</html>", { status: 502 });

const STORES = [
  ["node", "/node/status", "/node/fabrics", "/node/stream"],
  ["controller", "/controller/status", "/controller/nodes", "/controller/stream"],
] as const;

for (const [which, status, list, stream] of STORES) {
  describe(`the ${which} store on a connection that fails`, () => {
    const connected = async (opts?: Parameters<typeof server>[0]) => {
      const h = server(opts);
      const store = h.ui[which];
      await store.loadStatus();
      store.connect();
      await wait(20);
      return { ...h, store };
    };

    it("keeps the status a failed read says nothing about", async () => {
      const { s, store, close } = await connected();
      s.fail.set(status, gateway);
      await store.loadStatus();
      expect([store.status !== null, store.statusError !== null, store.isAdmin]).toEqual([true, true, true]);
      s.fail.clear();
      await store.loadStatus();
      expect(store.statusError).toBeNull();
      close();
    });

    it("reads again what the gap hid until it is read, and says since when it is not live", async () => {
      const { s, store, close, count } = await connected();
      expect(store.live).toEqual({ state: "open", asOf: null });
      const alive = Date.now();
      const epoch = store.gapEpoch;
      s.fail.set(list, gateway);
      s.ends.get(stream)!();
      await wait(1500);
      expect(s.opens.filter((p) => p === stream)).toHaveLength(2);
      const tries = count(list);
      expect(tries).toBeGreaterThan(0);
      expect(store.live.state).toBe("lost");
      expect(Math.abs(store.live.asOf! - alive)).toBeLessThan(100);
      await wait(4000);
      expect(count(list)).toBeGreaterThan(tries);
      s.fail.clear();
      await wait(10_000);
      expect(store.live).toEqual({ state: "open", asOf: null });
      // The pages' own reads failed as well: they are asked again.
      expect(store.gapEpoch).toBeGreaterThan(epoch + 1);
      const settled = count(list);
      await wait(60_000);
      expect(count(list)).toBe(settled);
      close();
    });

    it("says lost while the stream cannot be opened again", async () => {
      const { s, store, close } = await connected();
      s.net = "down";
      s.ends.get(stream)!();
      await wait(3000);
      expect(store.live.state).toBe("lost");
      expect(store.status).not.toBeNull();
      s.net = "up";
      await wait(60_000);
      expect(store.live.state).toBe("open");
      close();
    });

    it("asks a read again that hung on the dead connection", async () => {
      const { s, store, close, count } = await connected();
      s.net = "hang";
      let done = false;
      void store.loadStatus().then(() => (done = true));
      await wait(0);
      const asked = count(status);
      s.ends.get(stream)!();
      s.net = "down";
      await wait(3000);
      expect(store.live.state).toBe("lost");
      expect([count(status) > asked, done]).toEqual([true, true]);
      close();
    });

    it("says what a host's channel says, and lost until the host's resync was read", async () => {
      const { s, store, host, close } = await connected({ subscribe: true });
      expect(store.live).toEqual({ state: "unknown", asOf: null });
      const at = Date.now();
      host[which].state!({ state: "open", lastAlive: at });
      expect(store.live.state).toBe("open");
      host[which].state!({ state: "lost", lastAlive: at });
      expect(store.live).toEqual({ state: "lost", asOf: at });
      s.fail.set(list, gateway);
      host[which].state!({ state: "open", lastAlive: at + 5000 });
      host[which].resync!();
      await wait(10);
      expect(store.live.state).toBe("lost");
      s.fail.clear();
      await wait(5000);
      expect(store.live.state).toBe("open");
      close();
    });

    it("gets the right back that was missing for a moment", async () => {
      for (const missing of [false, "refused"] as const) {
        const { s, store, close } = await connected();
        s.admin = missing;
        await store.loadStatus();
        expect(store.adminDenied).toBe(true);
        s.admin = true;
        await wait(5100);
        expect(store.adminDenied).toBe(false);
        await wait(100);
        expect(store.live.state).toBe("open");
        close();
      }
    });

    it("opens a refused stream again while the status grants the right", async () => {
      const { s, store, close } = await connected();
      s.stream[stream] = 403;
      s.ends.get(stream)!();
      await wait(1500);
      expect(store.streamDenied).toBe("forbidden");
      expect(store.adminDenied).toBe(false);
      await wait(16_000);
      expect(store.streamDenied).toBe("forbidden");
      s.stream = {};
      await wait(31_000);
      expect([store.streamDenied, store.live.state]).toEqual([null, "open"]);
      const opens = s.opens.length;
      await wait(120_000);
      expect(s.opens).toHaveLength(opens);
      close();
    });

    it("does not ask while nobody looks, after a sign-out, or where the user has to enter the secret", async () => {
      const a = await connected();
      a.s.admin = false;
      await a.store.loadStatus();
      await wait(20);
      hidden = true;
      const before = a.count(status);
      await wait(120_000);
      expect(a.count(status)).toBe(before);
      hidden = false;
      a.close();

      const b = await connected();
      b.ui.reset();
      const asked = b.count(status);
      await wait(120_000);
      expect(b.count(status)).toBe(asked);

      const c = await connected({ secret: true });
      c.s.admin = false;
      await c.store.loadStatus();
      await wait(20);
      const once = c.count(status);
      await wait(120_000);
      expect(c.count(status)).toBe(once);
      c.close();
    });
  });
}

describe("what the page asked for once", () => {
  it("is read again after a gap, also when the first read failed", async () => {
    const h = server();
    await Promise.all([h.ui.node.loadStatus(), h.ui.controller.loadStatus()]);
    h.ui.node.connect();
    h.ui.controller.connect();
    await wait(20);
    for (const p of ["/node/exposure", "/controller/updates", "/controller/credentials"]) h.s.fail.set(p, gateway);
    await Promise.all([h.ui.node.loadExposure(), h.ui.controller.loadUpdates(), h.ui.controller.loadCredentials()]);
    expect(h.ui.controller.updatesError).not.toBeNull();
    h.s.fail.clear();
    h.toast.error.mockClear();
    h.s.ends.get("/node/stream")!();
    h.s.ends.get("/controller/stream")!();
    await wait(1500);
    expect(h.ui.node.items.length).toBeGreaterThan(0);
    expect(h.ui.controller.updates).not.toBeNull();
    expect(h.ui.controller.credentials.length).toBeGreaterThan(0);
    expect(h.ui.controller.updatesError).toBeNull();
    h.close();
  });

  it("a queue an event asked for fails without a message of its own", async () => {
    const h = server({ subscribe: true });
    await h.ui.controller.loadStatus();
    h.s.fail.set("/controller/updates", gateway);
    h.ui.controller.applyEvent({ type: "update", data: { update_kind: "status" } } as never);
    await wait(1500);
    expect(h.count("/controller/updates")).toBe(1);
    expect(h.toast.error).not.toHaveBeenCalled();
    expect(h.ui.controller.updatesError).not.toBeNull();
    await h.ui.controller.loadUpdates();
    expect(h.toast.error).toHaveBeenCalledTimes(1);
    h.close();
  });
});

describe("a controller behind a proxy", () => {
  it("is not absent for the proxy's 404", async () => {
    const h = server();
    await h.ui.controller.loadStatus();
    h.s.fail.set("/controller/status", () => new Response("no such add-on", { status: 404 }));
    await h.ui.controller.loadStatus();
    expect([h.ui.controller.present, h.ui.controller.status !== null]).toEqual([true, true]);
    h.s.fail.set("/controller/status", () => problem(404, "not_found"));
    await h.ui.controller.loadStatus();
    expect(h.ui.controller.present).toBe(false);
    h.close();
  });
});

describe("a node that was deleted", () => {
  function keyed() {
    const h = server();
    const onNodesChanged = vi.fn();
    const store = createNodeStore(createClient("/api/v1", h.fetchImpl).forNode("kitchen"), { t: (k) => k, toast: h.toast, onNodesChanged });
    return { ...h, store, onNodesChanged };
  }

  it("is told to whoever keeps the list, and its stream is not asked for on and on", async () => {
    const { s, store, onNodesChanged } = keyed();
    await store.loadStatus();
    store.connect();
    await wait(20);
    s.stream["/node/stream"] = 404;
    s.fail.set("/node/status", () => problem(404, "not_found"));
    s.ends.get("/node/stream")!();
    await wait(1500);
    expect(store.gone).toBe(true);
    expect(onNodesChanged).toHaveBeenLastCalledWith(["kitchen"]);
    const opens = s.opens.length;
    await wait(120_000);
    expect(s.opens).toHaveLength(opens);
    // Created again under its key.
    s.stream = {};
    s.fail.clear();
    await wait(31_000);
    expect([store.gone, store.live.state]).toEqual([false, "open"]);
    store.close();
  });
});

describe("the log after a gap", () => {
  const rec = (seq: number): LogRecord => ({ seq, time: "2026-11-18T12:00:00Z", level: "info", msg: `m${seq}`, attrs: {} });
  const LOG = "/operation/log/stream";

  it("hands the ring on as one list, and asks for it until it answers", async () => {
    const { s, ui } = server();
    const ring = "/operation/log?limit=2000";
    s.fail.set(ring, gateway);
    const one = vi.fn();
    const all = vi.fn();
    const states: string[] = [];
    const close = ui.subscribeLog(one, undefined, (x) => states.push(x.state), all);
    await wait(20);
    s.ends.get(LOG)!();
    await wait(1500);
    expect(s.sent).toContain(ring);
    s.fail.set(ring, () => json({ records: [rec(1), rec(2)] }));
    await wait(5000);
    expect(all.mock.calls).toEqual([[[rec(1), rec(2)]]]);
    expect(one).not.toHaveBeenCalled();
    expect(states.at(-1)).toBe("open");
    close();
  });

  it("is opened again after a refusal, with what was missed", async () => {
    const { s, ui } = server();
    s.fail.set("/operation/log?limit=2000", () => json({ records: [rec(1)] }));
    s.stream[LOG] = 403;
    const got: number[] = [];
    const denied = vi.fn();
    const close = ui.subscribeLog((r) => got.push(r.seq), denied);
    await wait(20);
    expect(denied).toHaveBeenCalledWith("forbidden");
    s.stream = {};
    await wait(5100);
    expect(got).toEqual([1]);
    close();
    const opens = s.opens.length;
    await wait(60_000);
    expect(s.opens).toHaveLength(opens);
  });
});

