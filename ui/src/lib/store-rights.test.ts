// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// What an administrator's requests put into the stores stands as long as the
// admin right does: it goes with a status that no longer grants it, with a
// refused status, and with a host's reset.
import { describe, expect, it, vi } from "vitest";
import { body } from "../test/support";
import { createClient, type ExposureSchema, type Item, type Pairing, type Status, type Window } from "./api/client";
import { createFabricUI } from "./context";
import { createNodeStore } from "./store.svelte";
import { linkRemovalKey, linkRunKey } from "./controller-store.svelte";

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const refused = () => json({ code: "forbidden", title: "Admin rights required", status: 403, type: "x" }, 403);
const sse = () => new Response(new ReadableStream<Uint8Array>(), { status: 200, headers: { "Content-Type": "text/event-stream" } });
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

/** A host in host mode whose session has the admin right or not; `hold` keeps an answer back until released. */
function host(opts: { hub?: boolean } = {}) {
  const session = { admin: true as boolean | "refused" };
  const streams: { url: string; signal?: AbortSignal | null }[] = [];
  const held = new Map<string, () => void>();
  const hold = new Set<string>();
  const open = { commissioning_window_open: true, window_kind: "basic", commissioning_window_duration_seconds: 300 };
  const answers: Record<string, () => unknown> = {
    "GET /node/status": () => ({ ...body<Status>("node-status.200"), ...open, csrf_token: undefined, admin: session.admin }),
    "GET /controller/status": () => ({ ...body<object>("controller-status.200"), csrf_token: undefined, admin: session.admin }),
    "GET /node/pairing": () => ({ ...body<Pairing>("node-pairing.200-window"), window_open: true }),
    "POST /node/pairing/window": () => body<Window>("node-pairing-window.200"),
    "GET /node/fabrics": () => body("node-fabrics.200"),
    "GET /node/exposure/schema": () => body<ExposureSchema>("node-exposure-schema.200"),
    "GET /node/exposure": () => body<{ items: Item[] }>("node-exposure.200"),
    "GET /nodes": () => ({ nodes: [{ key: "default", label: "Home", enabled: true }] }),
    "GET /controller/nodes": () => body("controller-nodes.200"),
    "GET /controller/credentials": () => body("controller-credentials.200"),
    "GET /controller/updates": () => body("controller-updates.200"),
  };
  const client = createClient("/api/v1", async (url, init) => {
    if (url.endsWith("/stream")) {
      streams.push({ url, signal: init?.signal });
      return sse();
    }
    const key = `${init?.method ?? "GET"} ${url.replace("/api/v1", "")}`;
    const res = key.endsWith("/status") && session.admin === "refused" ? refused() : answers[key] ? json(answers[key]()) : json({ code: "not_found", title: "x", status: 404, type: "x" }, 404);
    if (hold.has(key)) await new Promise<void>((r) => held.set(key, r));
    return res;
  });
  const ui = createFabricUI({
    client,
    t: (k) => k,
    toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
    ...(opts.hub ? { subscribe: () => () => {}, subscribeController: () => () => {} } : {}),
  });
  return { ui, client, session, streams, hold, release: (key: string) => held.get(key)?.() };
}

/** Everything an administrator's pages read into the stores. */
async function fill(ui: ReturnType<typeof host>["ui"]) {
  await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
  await Promise.all([ui.node.hydrateCommissioning(), ui.node.loadFabrics(), ui.node.loadExposure(), ui.nodes.load()]);
  await Promise.all([ui.controller.loadNodes(), ui.controller.loadCredentials(), ui.controller.loadUpdates()]);
  ui.node.markDirty(ui.node.items[0], { name: "changed" });
  ui.node.applyEvent({ type: "cluster_event", data: { endpoint: 1 } as never });
  ui.controller.applyEvent({ type: "commissioning_progress", data: { phase: "succeeded", node_id_hex: "0000000000000001" } } as never);
}
const nodeHeld = ({ node }: ReturnType<typeof host>["ui"]) => ({
  codes: node.commissioning.window !== null,
  phase: node.commissioning.phase,
  fabrics: node.fabrics.length > 0,
  items: node.items.length > 0,
  schema: node.schema !== null,
  pending: node.hasDirty,
  event: node.clusterEvent !== null,
});
const controllerHeld = ({ controller }: ReturnType<typeof host>["ui"]) => ({
  nodes: controller.nodes.length > 0,
  credentials: controller.credentials.length > 0,
  updates: controller.updates !== null,
  progress: controller.progress.phase,
});
const FULL = { codes: true, phase: "open", fabrics: true, items: true, schema: true, pending: true, event: true };
const EMPTY = { codes: false, phase: "idle", fabrics: false, items: false, schema: false, pending: false, event: false };
const CONTROLLER_EMPTY = { nodes: false, credentials: false, updates: false, progress: "idle" };

describe("the admin right ends", () => {
  for (const [name, next] of [
    ["a status without it", false],
    ["a refused status", "refused"],
  ] as const) {
    it(`${name} empties both stores and says denied`, async () => {
      const { ui, session } = host({ hub: true });
      await fill(ui);
      expect(nodeHeld(ui)).toEqual(FULL);
      expect(controllerHeld(ui)).toEqual({ nodes: true, credentials: true, updates: true, progress: "succeeded" });
      expect([ui.node.adminDenied, ui.controller.adminDenied]).toEqual([false, false]);
      session.admin = next;
      await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
      expect(nodeHeld(ui)).toEqual(EMPTY);
      expect(controllerHeld(ui)).toEqual(CONTROLLER_EMPTY);
      expect([ui.node.adminDenied, ui.controller.adminDenied]).toEqual([true, true]);
      expect([ui.node.isAdmin, ui.controller.isAdmin]).toEqual([false, false]);
      ui.node.close();
      ui.controller.close();
    });
  }

  it("a failed status keeps what is held: it says nothing about the right", async () => {
    const { ui } = host({ hub: true });
    await fill(ui);
    vi.spyOn(ui.client, "status").mockRejectedValue(new Error("network"));
    vi.spyOn(ui.client, "controllerStatus").mockRejectedValue(new Error("network"));
    await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
    expect(nodeHeld(ui)).toEqual(FULL);
    expect(ui.node.adminDenied).toBe(false);
    expect(ui.controller.nodes.length).toBeGreaterThan(0);
    ui.node.close();
    ui.controller.close();
  });

  it("an answer on its way when the right ended is dropped", async () => {
    const { ui, session, hold, release } = host({ hub: true });
    await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
    const keys = ["GET /node/fabrics", "GET /node/exposure", "POST /node/pairing/window", "GET /controller/nodes", "GET /controller/credentials", "GET /controller/updates"];
    for (const k of keys) hold.add(k);
    const loads = [
      ui.node.loadFabrics(),
      ui.node.loadExposure(),
      ui.node.openWindow(300),
      ui.controller.loadNodes(),
      ui.controller.loadCredentials(),
      ui.controller.loadUpdates(),
    ];
    await flush();
    session.admin = false;
    await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
    for (const k of keys) release(k);
    await Promise.all(loads);
    expect(nodeHeld(ui)).toEqual(EMPTY);
    expect(controllerHeld(ui)).toEqual(CONTROLLER_EMPTY);
    expect([ui.node.fabricsLoading, ui.node.exposureLoading, ui.controller.nodesLoading]).toEqual([false, false, false]);
    ui.node.close();
  });

  it("the streams an administrator opened are closed; the controller's opens again with the right", async () => {
    const { ui, session, streams } = host();
    await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
    ui.node.connect();
    ui.controller.connect();
    await flush();
    const live = (path: string) => streams.filter((s) => s.url.endsWith(path) && !s.signal?.aborted).length;
    const first = [...streams];
    expect([live("/node/stream"), live("/controller/stream")]).toEqual([1, 1]);
    session.admin = false;
    await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
    await flush();
    expect(first.every((s) => s.signal?.aborted)).toBe(true);
    // The node's stream serves a request without the right too, filtered.
    expect([live("/node/stream"), live("/controller/stream")]).toEqual([1, 0]);
    session.admin = true;
    await ui.controller.loadStatus();
    await flush();
    expect(live("/controller/stream")).toBe(1);
    ui.node.close();
    ui.controller.close();
  });
});

describe("closing the node store", () => {
  it("drops the pairing codes with the countdown that would have ended them", async () => {
    const { ui } = host({ hub: true });
    await fill(ui);
    ui.node.close();
    expect(ui.node.commissioning).toMatchObject({ phase: "idle", window: null });
  });
});

describe("the pending selection", () => {
  const key = (ui: ReturnType<typeof host>["ui"]) => ui.node.items[0].key;

  it("is not shown without the admin right, and there again with it", async () => {
    const { ui, session } = host({ hub: true });
    await fill(ui);
    const changed = key(ui);
    session.admin = "refused";
    await ui.node.loadStatus();
    expect([ui.node.hasDirty, ui.node.pending.size, ui.node.stranded.length]).toEqual([false, 0, 0]);
    expect(ui.unsaved.any("node:")).toBe(true);
    session.admin = true;
    await ui.node.loadStatus();
    await ui.node.loadExposure();
    expect(ui.node.pending.get(changed)).toMatchObject({ name: "changed" });
    ui.node.close();
  });

  it("outlives the store and a suspended session, and goes with the user", async () => {
    const { ui, client } = host({ hub: true });
    client.setToken("secret");
    await fill(ui);
    const changed = key(ui);
    ui.suspend();
    expect(nodeHeld(ui)).toEqual(EMPTY);
    expect(controllerHeld(ui)).toEqual(CONTROLLER_EMPTY);
    expect([ui.node.adminDenied, ui.controller.adminDenied, client.currentToken?.()]).toEqual([true, true, undefined]);
    const next = createNodeStore(client, { t: (k) => k, toast: ui.toast, subscribe: () => () => {}, unsaved: ui.unsaved });
    await next.loadStatus();
    expect(next.pending.get(changed)).toMatchObject({ name: "changed" });
    ui.reset();
    expect([next.hasDirty, ui.unsaved.any()]).toEqual([false, false]);
  });
});

describe("ui.reset()", () => {
  it("empties every store, forgets the token and closes the streams; the next status fills them again", async () => {
    const { ui, client, streams } = host();
    client.setToken("secret");
    await fill(ui);
    ui.node.connect();
    ui.controller.connect();
    await flush();
    sessionStorage.setItem(linkRemovalKey("/api/v1"), "{}");
    sessionStorage.setItem(linkRunKey("/api/v1"), "{}");
    ui.reset();
    expect(nodeHeld(ui)).toEqual(EMPTY);
    expect(controllerHeld(ui)).toEqual(CONTROLLER_EMPTY);
    expect([ui.node.status, ui.controller.status, ui.nodes.list, ui.nodes.loaded]).toEqual([null, null, [], false]);
    expect([ui.node.adminDenied, ui.controller.adminDenied]).toEqual([true, true]);
    expect(client.currentToken?.()).toBeUndefined();
    expect(streams.every((s) => s.signal?.aborted)).toBe(true);
    expect([sessionStorage.getItem(linkRemovalKey("/api/v1")), sessionStorage.getItem(linkRunKey("/api/v1"))]).toEqual([null, null]);
    // The host serves a controller whoever is signed in.
    expect(ui.controller.present).toBe(true);
    await Promise.all([ui.node.loadStatus(), ui.controller.loadStatus()]);
    expect([ui.node.adminDenied, ui.controller.adminDenied]).toEqual([false, false]);
    ui.node.close();
    ui.controller.close();
  });

  it("drops a status on its way", async () => {
    const { ui, hold, release } = host({ hub: true });
    hold.add("GET /node/status");
    hold.add("GET /controller/status");
    const reads = [ui.node.loadStatus(), ui.controller.loadStatus()];
    await flush();
    ui.reset();
    release("GET /node/status");
    release("GET /controller/status");
    await Promise.all(reads);
    expect([ui.node.status, ui.controller.status]).toEqual([null, null]);
  });
});
