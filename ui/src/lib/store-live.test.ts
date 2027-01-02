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
  "/nodes": "nodes.200",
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
    /** Holds an answer back. */
    slow: (): Promise<void> | undefined => undefined,
    sent: [] as string[],
    opens: [] as string[],
    ends: new Map<string, () => void>(),
    /** Writes an event to a stream, by path. */
    say: new Map<string, (type: string, data: unknown) => void>(),
    alive: [] as unknown[],
    /** How POST /stream/alive answers. */
    onAlive: () => new Response(null, { status: 204 }),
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
          s.say.set(path, (type, data) => c.enqueue(enc.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)));
          s.ends.set(path, () => (over(), c.close()));
        },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    if (path === "/stream/alive") return s.alive.push(JSON.parse(String(init?.body))), s.onAlive();
    await s.slow();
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
  return { s, ui, client, toast, host, count, fetchImpl, close: () => (ui.node.close(), ui.controller.close(), ui.nodes.close()) };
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

describe("a session that starts again on the same stores", () => {
  const held = (ui: ReturnType<typeof server>["ui"]) => [ui.node.items.length > 0, ui.node.fabrics.length > 0, ui.controller.nodes.length > 0, ui.controller.credentials.length > 0];

  for (const subscribe of [true, false]) {
    it(`reads what the pages had asked for, on ${subscribe ? "a host's channel" : "its own stream"}, and tells them`, async () => {
      const { ui, close } = server({ subscribe });
      await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
      ui.node.connect();
      ui.controller.connect();
      await Promise.all([ui.node.loadExposure(), ui.node.loadFabrics(), ui.controller.loadNodes(), ui.controller.loadCredentials()]);
      await wait(20);
      expect(held(ui)).toEqual([true, true, true, true]);
      const told = vi.fn();
      ui.controller.onResync(told);
      ui.suspend();
      expect(held(ui)).toEqual([false, false, false, false]);
      ui.node.connect();
      ui.controller.connect();
      await wait(7000);
      expect(held(ui)).toEqual([true, true, true, true]);
      expect(told).toHaveBeenCalled();
      close();
    });
  }

  it("asks for the controller's status until the host answers", async () => {
    const { s, ui, close } = server();
    await ui.controller.loadStatus();
    ui.controller.connect();
    await wait(20);
    ui.suspend();
    s.net = "down";
    ui.controller.connect();
    await wait(20);
    s.net = "up";
    await wait(40_000);
    expect([ui.controller.isAdmin, ui.controller.live.state]).toEqual([true, "open"]);
    close();
  });
});

describe("a page that stays without the right", () => {
  const denied = async (which: "node" | "controller") => {
    const h = server();
    h.s.admin = false;
    const store = h.ui[which];
    await store.loadStatus();
    store.connect();
    await wait(20);
    return { ...h, store, asked: () => h.count(`/${which}/status`) };
  };
  for (const which of ["node", "controller"] as const) {
    it(`asks for the ${which}'s status often at first and seldom later`, async () => {
      const { asked, close } = await denied(which);
      const before = asked();
      await wait(120_000);
      expect(asked() - before).toBeGreaterThanOrEqual(5);
      await wait(480_000);
      const settled = asked();
      await wait(3_600_000);
      expect(asked() - settled).toBeLessThanOrEqual(25);
      expect(asked() - settled).toBeGreaterThanOrEqual(11);
      close();
    });

    it(`asks for the ${which}'s status at once when the page or the network is back, and goes on as at first`, async () => {
      const { s, store, asked, close } = await denied(which);
      await wait(1_200_000);
      hidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
      await wait(600_000);
      const resting = asked();
      hidden = false;
      document.dispatchEvent(new Event("visibilitychange"));
      await wait(10);
      expect(asked()).toBeGreaterThan(resting);
      await wait(1_200_000);
      const slow = asked();
      window.dispatchEvent(new Event("online"));
      await wait(10);
      expect(asked()).toBeGreaterThan(slow);
      s.admin = true;
      await wait(6000);
      expect(store.adminDenied).toBe(false);
      close();
    });

    it(`starts anew for the ${which} when the refusal changes`, async () => {
      const { s, store, close } = await denied(which);
      await wait(1_200_000);
      s.fail.set(`/${which}/status`, () => problem(403, "host_not_allowed"));
      await store.loadStatus();
      s.fail.clear();
      s.admin = true;
      await wait(6000);
      expect(store.adminDenied).toBe(false);
      close();
    });
  }

  it("does so too when the node's stream is open again", async () => {
    const { s, store, close } = await denied("node");
    await wait(1_200_000);
    s.ends.get("/node/stream")!();
    await wait(1500);
    expect(store.live.state).toBe("open");
    s.admin = true;
    await wait(6000);
    expect(store.adminDenied).toBe(false);
    close();
  });
});

describe("after close()", () => {
  it("nothing is sent, whatever was under way", async () => {
    for (const subscribe of [true, false]) {
      const { s, ui, host, close } = server({ subscribe });
      const open = { ...body<Status>("node-status.200"), csrf_token: "fresh", commissioning_window_open: true };
      await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
      ui.node.connect();
      ui.controller.connect();
      await wait(20);
      let answer: () => void = () => {};
      const held = new Promise<void>((ok) => (answer = ok));
      s.fail.set("/nodes", gateway);
      const status = s.slow;
      s.slow = () => held;
      s.fail.set("/node/status", () => json(open));
      if (subscribe) {
        host.node.resync!();
        host.controller.resync!();
      } else {
        ui.node.resync();
        ui.controller.resync();
      }
      await wait(0);
      close();
      const sent = [...s.sent, ...s.opens];
      answer();
      s.slow = status;
      await wait(600_000);
      expect([...s.sent, ...s.opens]).toEqual(sent);
    }
  });
});

describe("a server that asks who is still there", () => {
  const connect = async () => {
    const h = server();
    await Promise.all([h.ui.node.loadStatus(), h.ui.controller.loadStatus()]);
    h.ui.node.connect();
    h.ui.controller.connect();
    const log = h.ui.subscribeLog(() => {});
    await wait(20);
    return { ...h, end: () => (log(), h.close()) };
  };

  it("is answered once on each stream, and told nothing unasked", async () => {
    const { s, end } = await connect();
    await wait(600_000);
    expect(s.alive).toEqual([]);
    for (const [i, path] of ["/node/stream", "/controller/stream", "/operation/log/stream"].entries()) {
      s.say.get(path)!("stream_check", { id: `round-${i}` });
      await wait(20);
      expect(s.alive).toHaveLength(i + 1);
      expect(s.alive.at(-1)).toEqual({ id: `round-${i}` });
    }
    await wait(600_000);
    expect(s.alive).toHaveLength(3);
    end();
  });

  it("is not answered again when the answer failed, whichever way", async () => {
    const { s, ui, end } = await connect();
    ui.client.setToken("old");
    for (const fail of [() => problem(403, "forbidden"), gateway, () => { throw new TypeError("network"); }]) {
      s.alive = [];
      s.onAlive = fail;
      s.say.get("/node/stream")!("stream_check", { id: "x" });
      await wait(60_000);
      expect(s.alive).toHaveLength(1);
    }
    expect(ui.node.live.state).toBe("open");
    end();
  });
});

describe("a host whose callback throws", () => {
  it("does not keep the store from saying that it is live", async () => {
    const h = server();
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const store = createNodeStore(h.client, {
      t: (k) => k,
      toast: h.toast,
      onNodesChanged: () => {
        throw new Error("the host's");
      },
    });
    await store.loadStatus();
    store.connect();
    await wait(20);
    h.s.ends.get("/node/stream")!();
    await wait(1500);
    expect(store.live.state).toBe("open");
    expect(said).toHaveBeenCalled();
    said.mockRestore();
    store.close();
  });
});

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

  it("is opened again after growing pauses while it is refused, and not while it is being opened", async () => {
    const { s, ui } = server();
    s.stream[LOG] = 403;
    const close = ui.subscribeLog(() => {});
    await wait(300_000);
    expect(s.opens.length).toBeLessThanOrEqual(17);
    expect(s.opens.length).toBeGreaterThan(5);
    close();

    const b = server();
    b.s.stream[LOG] = 403;
    const end = b.ui.subscribeLog(() => {});
    await wait(20);
    b.s.net = "hang";
    await wait(5100);
    expect(b.s.opens).toHaveLength(2);
    await wait(22_000);
    expect(b.s.opens).toHaveLength(2);
    end();
  });

  it("is not read again for a page that throws on it", async () => {
    const { s, ui } = server();
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const ring = "/operation/log?limit=2000";
    s.fail.set(ring, () => json({ records: [rec(1)] }));
    const close = ui.subscribeLog(
      () => {},
      undefined,
      undefined,
      () => {
        throw new Error("the page's");
      },
    );
    await wait(20);
    s.ends.get(LOG)!();
    await wait(60_000);
    expect(s.sent.filter((p) => p === ring)).toHaveLength(1);
    expect(said).toHaveBeenCalled();
    said.mockRestore();
    close();
  });
});
