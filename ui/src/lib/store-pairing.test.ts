// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The pairing flow against the window the status names: the page's own fresh window,
// an erase under an open flow, the codes after the flow.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { body, createStreamClient, fixtureFetch } from "../test/support";
import { createClient, type Status } from "./api/client";
import { createNodeStore } from "./store.svelte";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const t = (k: string) => k;
const toast = { info: vi.fn(), success: vi.fn(), error: vi.fn() };

const failed = () => new Response(JSON.stringify({ type: "about:blank", title: "x", status: 500, code: "internal" }), { status: 500 });
const configured = () =>
  new Response(JSON.stringify({ ...body<Record<string, unknown>>("node-pairing.200"), source: "configured", window_open: true }), { status: 200 });

// A node store over a status the test sets and a pairing answer it picks;
// sent records every request.
function harness(opts: { pairing: () => Response; status?: () => Response | null }) {
  let st: Status = { ...body<Status>("node-status.200"), commissioning_window_open: false, window_kind: "none" };
  const ff = fixtureFetch(["node-pairing-window.200", "node-fabrics.200"]);
  const sent: string[] = [];
  const client = createClient("/api/v1", async (url, init) => {
    sent.push(`${init?.method ?? "GET"} ${url.replace("/api/v1", "")}`);
    if (url.endsWith("/node/status")) return opts.status?.() ?? new Response(JSON.stringify(st), { status: 200 });
    if (url.endsWith("/node/pairing")) return opts.pairing();
    return ff.fetch(url, init);
  });
  const store = createNodeStore(client, { t, toast, subscribe: () => () => {} });
  return {
    store,
    reads: () => sent.filter((s) => s === "GET /node/pairing").length,
    set: (patch: Partial<Status>) => (st = { ...st, ...patch }),
  };
}

const fresh = body<{ qr_code: string; manual_code: string }>("node-pairing-window.200");
const basic = (seconds = 300): Partial<Status> => ({
  commissioning_window_open: true,
  window_kind: "basic",
  window_deadline: new Date(Date.now() + seconds * 1000).toISOString(),
  commissioning_window_duration_seconds: seconds,
});

describe("the page's own window on fresh credentials", () => {
  // The handler's default: POST /node/pairing/window opens a basic window
  // and the status names it window_kind basic; its window_opened follows
  // on the stream.
  it("its own window_opened keeps the codes the POST answered and reads none", async () => {
    const h = harness({ pairing: failed });
    h.set(basic());
    await h.store.openWindow(300);
    h.store.applyEvent({ type: "window_opened", data: { duration_seconds: 300 } });
    await vi.advanceTimersByTimeAsync(50);
    expect({ phase: h.store.commissioning.phase, qr: h.store.commissioning.window?.qr_code, reads: h.reads() }).toEqual({
      phase: "open",
      qr: fresh.qr_code,
      reads: 0,
    });
  });

  it("a resync keeps the codes of its own window and reads none", async () => {
    const h = harness({ pairing: failed });
    h.set(basic());
    await h.store.openWindow(300);
    await vi.advanceTimersByTimeAsync(10_000);
    h.store.resync();
    await vi.advanceTimersByTimeAsync(50);
    expect({ phase: h.store.commissioning.phase, qr: h.store.commissioning.window?.qr_code, reads: h.reads() }).toEqual({
      phase: "open",
      qr: fresh.qr_code,
      reads: 0,
    });
  });

  it("a window opened while the status was not read is taken as its own at the next status", async () => {
    let down = true;
    const h = harness({ pairing: failed, status: () => (down ? new Response("{}", { status: 503 }) : null) });
    h.set(basic());
    await h.store.openWindow(300);
    down = false;
    h.store.applyEvent({ type: "window_opened", data: { duration_seconds: 300 } });
    await vi.advanceTimersByTimeAsync(50);
    expect({ phase: h.store.commissioning.phase, qr: h.store.commissioning.window?.qr_code, reads: h.reads() }).toEqual({
      phase: "open",
      qr: fresh.qr_code,
      reads: 0,
    });
  });

  it("a later window of another kind still replaces the codes", async () => {
    const h = harness({ pairing: configured });
    h.set(basic());
    await h.store.openWindow(300);
    h.set({ window_kind: "enhanced", window_deadline: new Date(Date.now() + 900_000).toISOString() });
    h.store.resync();
    await vi.advanceTimersByTimeAsync(50);
    expect(h.reads()).toBe(1);
    expect(h.store.commissioning.window?.qr_code).not.toBe(fresh.qr_code);
  });
});

// Contract 0.11.0: an administrator's basic window (OpenBasicCommissioningWindow,
// on the node's own passcode) has its own kind. No page renders the kind; the
// store compares it, and the pairing's window_match decides the notice.
describe("window_kind administrator_basic (0.11.0)", () => {
  it("replaces the page's own window under an open flow and is judged by window_match", async () => {
    const h = harness({ pairing: () => new Response(JSON.stringify({ ...body<Record<string, unknown>>("node-pairing.200"), source: "configured", window_open: true, window_match: true }), { status: 200 }) });
    h.set(basic());
    await h.store.openWindow(300);
    h.set({ window_kind: "administrator_basic", window_deadline: new Date(Date.now() + 900_000).toISOString() });
    h.store.resync();
    await vi.advanceTimersByTimeAsync(50);
    expect(h.reads()).toBe(1);
    expect(h.store.commissioning).toMatchObject({ phase: "open", foreignWindow: false });
    expect(h.store.commissioning.window?.qr_code).not.toBe(fresh.qr_code);
  });
});

// Contract 0.12.0: `other`, an open window of a kind the contract does not
// name (one a later go-fabric adds). The store treats it as any kind: a
// change of kind under an open flow is another window, judged afresh.
describe("window_kind other (0.12.0)", () => {
  it("replaces the page's own window under an open flow and is judged by window_match", async () => {
    const h = harness({ pairing: () => new Response(JSON.stringify({ ...body<Record<string, unknown>>("node-pairing.200"), source: "configured", window_open: true, window_match: false }), { status: 200 }) });
    h.set(basic());
    await h.store.openWindow(300);
    h.set({ window_kind: "other", window_deadline: new Date(Date.now() + 900_000).toISOString() });
    h.store.resync();
    await vi.advanceTimersByTimeAsync(50);
    expect(h.reads()).toBe(1);
    expect(h.store.commissioning).toMatchObject({ phase: "open", foreignWindow: true });
  });
});

describe("an erase under an open Pair flow", () => {
  // The erase ends the node; the new node opens its own window on the
  // configured credentials. The page resyncs once the node answers.
  it("a resync after the erase replaces the erased node's codes", async () => {
    const h = harness({ pairing: configured });
    h.set(basic());
    await h.store.openWindow(300);
    expect(h.store.commissioning.window?.qr_code).toBe(fresh.qr_code);
    h.set({ commissioning_window_open: true, window_kind: "own", fabric_count: 0, window_deadline: new Date(Date.now() + 48 * 3600_000).toISOString() });
    h.store.resync();
    await vi.advanceTimersByTimeAsync(50);
    expect(h.store.commissioning.window?.qr_code ?? null).not.toBe(fresh.qr_code);
  });

  // The host ends the erased node's stream (NodeSwitch.Set): the browser
  // reopens it and the open resyncs the store.
  it("a stream the server ends is reopened, and its open resyncs", async () => {
    const sources: { emit: (type: string) => void; readyState: number }[] = [];
    class Source {
      readyState = 0;
      listeners = new Map<string, (() => void)[]>();
      constructor() {
        sources.push(this);
      }
      addEventListener(type: string, fn: () => void) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
      }
      close() {
        this.readyState = 2;
      }
      emit(type: string) {
        if (type === "open") this.readyState = 1;
        for (const fn of this.listeners.get(type) ?? []) fn();
      }
    }
    vi.stubGlobal("EventSource", Source);
    try {
      const ff = fixtureFetch(["node-status.200", "node-fabrics.200"]);
      const store = createNodeStore(createStreamClient("/api/v1", ff.fetch), { t, toast });
      store.connect();
      sources[0].emit("open");
      expect(ff.sent).toHaveLength(0);
      // The response ends: EventSource reports an error while it connects again.
      sources[0].readyState = 0;
      sources[0].emit("error");
      sources[0].emit("open");
      await vi.advanceTimersByTimeAsync(10);
      expect(ff.sent.map((s) => `${s.method} ${s.path}`)).toEqual(expect.arrayContaining(["GET /api/v1/node/status", "GET /api/v1/node/fabrics"]));
      store.close();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the codes leave the store with their window", () => {
  it("a fabric added ends the flow without the window's codes", async () => {
    const h = harness({ pairing: failed });
    h.set(basic());
    await h.store.openWindow(300);
    h.store.applyEvent({ type: "fabric_added", data: { fabric_index: 2, label: "Home" } } as never);
    expect(h.store.commissioning).toMatchObject({ phase: "success", window: null, addedFabricLabel: "Home" });
  });
});

describe("the countdown", () => {
  it("counts the time the device slept", async () => {
    const h = harness({ pairing: configured });
    h.set(basic());
    await h.store.openWindow(300);
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.store.commissioning.remaining).toBe(298);
    // No timer runs in a sleeping device; its clock goes on.
    vi.setSystemTime(Date.now() + 100_000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.store.commissioning.remaining).toBe(197);
    vi.setSystemTime(Date.now() + 200_000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.store.commissioning).toMatchObject({ phase: "idle", window: null });
  });

  it("never counts up when the clock is set back", async () => {
    const h = harness({ pairing: configured });
    h.set(basic());
    await h.store.openWindow(300);
    await vi.advanceTimersByTimeAsync(2000);
    vi.setSystemTime(Date.now() - 3_600_000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.store.commissioning.remaining).toBeLessThanOrEqual(298);
  });

  it("follows what the node counts after a gap", async () => {
    const h = harness({ pairing: configured });
    h.set({ ...basic(), window_remaining_seconds: 300 });
    await h.store.openWindow(300);
    h.set({ window_remaining_seconds: 120 });
    h.store.resync();
    await vi.advanceTimersByTimeAsync(20);
    expect(h.store.commissioning.remaining).toBe(120);
    h.store.close();
  });
});
