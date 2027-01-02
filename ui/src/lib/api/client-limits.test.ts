// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Every request ends: with its answer, at its limit, or with its caller's signal.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, createClient, isNoAnswer, NoAnswerError, type FabricClient, type RequestKind } from "./client";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
const never = () => new Promise<Response>(() => {});
const N = "0000000000000011";
const END = { node_id_hex: N, endpoint: 1 };

/** When a call on a host that never answers is given up, in seconds, and with what. */
async function givenUp(ask: (c: FabricClient) => Promise<unknown>, opts?: Parameters<typeof createClient>[2]) {
  let err: unknown;
  const start = Date.now();
  let end = 0;
  ask(createClient("/api/v1", never, opts)).catch((e: unknown) => {
    err = e;
    end = Date.now();
  });
  await vi.advanceTimersByTimeAsync(7_200_000);
  return { err: err as NoAnswerError | undefined, seconds: (end - start) / 1000 };
}

describe("a request that is never answered", () => {
  const table: [RequestKind, number, boolean, (c: FabricClient) => Promise<unknown>][] = [
    ["status", 15, false, (c) => c.status()],
    ["status", 15, false, (c) => c.controllerStatus()],
    ["list", 30, false, (c) => c.fabrics()],
    ["list", 30, false, (c) => c.previewExposure([])],
    ["device_read", 120, false, (c) => c.nodeAcl(N)],
    ["device_read", 120, false, (c) => c.nodeAcl(N)],
    ["device_read", 120, false, (c) => c.readAttributes(N, [])],
    ["interview", 300, false, (c) => c.interviewNode(N)],
    ["short_write", 30, true, (c) => c.openWindow(300)],
    ["device_write", 120, true, (c) => c.invokeCommand(N, { endpoint: 1, cluster_hex: "0x0006", command_hex: "0x01" } as never)],
    ["device_write", 120, true, (c) => c.invokeCommand(N, { endpoint: 1, cluster_hex: "0x0006", command_hex: "0x01" })],
    ["wake", 1050, true, (c) => c.invokeCommand(N, { endpoint: 1, cluster_hex: "0x0006", command_hex: "0x01" }, "w-1")],
    ["long_write", 150, true, (c) => c.applyExposure([])],
    ["long_write", 150, true, (c) => c.deleteNode("second")],
    ["long_write", 150, true, (c) => c.decommissionNode(N)],
    ["wake", 1050, true, (c) => c.decommissionNode(N, "w-1")],
    ["wake", 1230, true, (c) => c.interviewNode(N, "w-1")],
    ["status", 15, false, (c) => c.cancelWakeOperation("w-1")],
    ["discovery", 25, false, (c) => c.discover({ timeout: 10 })],
    ["discovery", 75, false, (c) => c.discover()],
    // 3 minutes of search and 600 s for the device found (CommissionRequest.timeout_seconds).
    ["commission", 930, true, (c) => c.commission({ code: "x" } as never)],
    ["commission", 210, true, (c) => c.commission({ code: "x", timeout_seconds: 60 } as never)],
    ["link_operation", 450, true, (c) => c.createLinks({ source: END, targets: [], plan: "", operation: "x", wait_seconds: 300 } as never)],
    ["link_operation", 270, true, (c) => c.removeLinks({ operation: "x" } as never)],
    ["link_plan", 45, false, (c) => c.planLinks({} as never)],
    ["link_check", 75, false, (c) => c.checkLinks({} as never)],
    ["topology", 45, false, (c) => c.controllerTopology(true)],
    ["diagnosis", 30, false, (c) => c.diagnose({} as never)],
    ["ping", 15, false, (c) => c.pingNode(N)],
    ["update_check", 30, false, (c) => c.checkUpdates()],
  ];
  it.each(table)("%s ends after %i s, write %s", async (kind, seconds, write, ask) => {
    const r = await givenUp(ask);
    expect(r.err).toBeInstanceOf(NoAnswerError);
    expect({ reason: r.err?.reason, kind: r.err?.kind, write: r.err?.write, seconds: r.seconds }).toEqual({ reason: "limit", kind, write, seconds });
  });

  it("takes a host's own limit by kind, and none at all", async () => {
    expect((await givenUp((c) => c.fabrics(), { limits: { list: 5000 } })).seconds).toBe(5);
    expect((await givenUp((c) => c.status(), { limits: { list: 5000 } })).seconds).toBe(15);
    expect((await givenUp((c) => c.fabrics(), { limits: false })).err).toBeUndefined();
  });

  it("counts the body too: headers alone are no answer", async () => {
    const c = createClient("/api/v1", async () => new Response(new ReadableStream({}), { status: 200 }));
    const p = expect(c.fabrics()).rejects.toMatchObject({ name: "NoAnswerError", reason: "limit" });
    await vi.advanceTimersByTimeAsync(30_000);
    await p;
  });

  it("aborts the request", async () => {
    let signal: AbortSignal | null | undefined;
    const c = createClient("/api/v1", (_u, init) => ((signal = init?.signal), never()));
    c.fabrics().catch(() => {});
    await vi.advanceTimersByTimeAsync(30_000);
    expect(signal?.aborted).toBe(true);
  });
});

it("a network that fails is no answer, with its cause", async () => {
  const cause = new TypeError("Failed to fetch");
  const err = await createClient("/api/v1", () => Promise.reject(cause)).closeWindow().catch((e: unknown) => e);
  expect(isNoAnswer(err)).toBe(true);
  expect(err).toMatchObject({ reason: "network", method: "POST", path: "/node/pairing/window/close", write: true, cause });
  expect(err).not.toBeInstanceOf(ApiError);
});

it("a token reload that is never answered does not hold the later calls", async () => {
  let hang = true;
  const c = createClient("/api/v1", async (url) => {
    if (url.endsWith("/status")) return hang ? never() : json({ enabled: true, csrf_token: "new" });
    return json({ code: "forbidden", title: "x", status: 403, type: "x" }, 403);
  });
  c.setToken("old");
  const first = c.fabrics().catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(31_000);
  expect(await first).toBeInstanceOf(ApiError);
  hang = false;
  await c.fabrics().catch(() => {});
  expect(c.currentToken?.()).toBe("new");
});

describe("withSignal", () => {
  it("ends the requests of that client only", async () => {
    const c = createClient("/api/v1", never);
    const ctrl = new AbortController();
    const own = c.fabrics();
    own.catch(() => {});
    const bound = c.withSignal(ctrl.signal).fabrics();
    ctrl.abort();
    await expect(bound).rejects.toMatchObject({ reason: "aborted", write: false });
    await expect(c.withSignal(ctrl.signal).status()).rejects.toMatchObject({ reason: "aborted" });
    await expect(Promise.race([own, Promise.resolve("open")])).resolves.toBe("open");
    await vi.advanceTimersByTimeAsync(30_000);
  });

  it("shares the token, keeps the node and what a host put in a method's place", async () => {
    const urls: string[] = [];
    const c = createClient("/api/v1", async (u) => (urls.push(u), json({ fabrics: [] })));
    const { signal } = new AbortController();
    c.setToken("t");
    const keyed = c.forNode("second").withSignal(signal);
    expect([keyed.currentToken?.(), keyed.nodeKey]).toEqual(["t", "second"]);
    await keyed.fabrics();
    await c.withSignal(signal).forNode("third").fabrics();
    expect(urls).toEqual(["/api/v1/nodes/second/fabrics", "/api/v1/nodes/third/fabrics"]);
    const host = { ...c, fabrics: async () => ({ fabrics: [] }) };
    await host.withSignal(signal).fabrics();
    expect(urls).toHaveLength(2);
  });
});

describe("the requests of contract 0.31.0", () => {
  async function sent(ask: (c: FabricClient) => Promise<unknown>) {
    let got: unknown[] = [];
    await ask(createClient("/api/v1", async (u, i) => ((got = [i?.method, u.replace("/api/v1", ""), i?.body ? JSON.parse(String(i.body)) : undefined]), json({}))));
    return got;
  }
  const H = `/controller/nodes/${N}`;
  const cases: [string, (c: FabricClient) => Promise<unknown>, unknown[]][] = [
    ["forget", (c) => c.forgetNode(N), ["POST", `${H}/forget`, undefined]],
    ["forget confirmed", (c) => c.forgetNode(N, { withoutDevice: true }), ["POST", `${H}/forget`, { confirm: "forget-without-device" }]],
    ["withdraw", (c) => c.withdrawUpdateConsent(N, 5), ["POST", "/controller/updates/consent/withdraw", { node_id_hex: N, target_software_version: 5 }]],
    ["commissionings", (c) => c.commissioningOperations(), ["GET", "/controller/commission/operations", undefined]],
    ["a commissioning", (c) => c.commissioningOperation("a-1"), ["GET", "/controller/commission/operations/a-1", undefined]],
    ["cancel a commissioning", (c) => c.cancelCommissioning("a-1"), ["DELETE", "/controller/commission/operations/a-1", undefined]],
    ["link operations", (c) => c.linkOperations(), ["GET", "/controller/links/operations", undefined]],
    ["no operation unasked", (c) => c.closeNodeWindow(N), ["POST", `${H}/window/close`, undefined]],
    ["remove a fabric", (c) => c.removeNodeFabric(N, 2, "w-1"), ["DELETE", `${H}/fabrics/2?wake_operation=w-1`, undefined]],
    ["decommission", (c) => c.decommissionNode(N, "w-1"), ["DELETE", `${H}?wake_operation=w-1`, undefined]],
    ["interview", (c) => c.interviewNode(N, "w-1"), ["POST", `${H}/interview?wake_operation=w-1`, undefined]],
    ["close a window", (c) => c.closeNodeWindow(N, "w-1"), ["POST", `${H}/window/close?wake_operation=w-1`, undefined]],
    ["open a window", (c) => c.openNodeWindow(N, 180, "w-1"), ["POST", `${H}/window?wake_operation=w-1`, { timeout_seconds: 180 }]],
    ["write", (c) => c.writeAttribute(N, { endpoint: 1 } as never, "w-1"), ["PUT", `${H}/attributes?wake_operation=w-1`, { endpoint: 1 }]],
    ["invoke", (c) => c.invokeCommand(N, { endpoint: 1 } as never, "w-1"), ["POST", `${H}/commands?wake_operation=w-1`, { endpoint: 1 }]],
    ["access list", (c) => c.setNodeAcl(N, [], 7, "w-1"), ["PUT", `${H}/acl?wake_operation=w-1`, { entries: [], data_version: 7 }]],
    ["bindings", (c) => c.setNodeBindings(N, 1, [], undefined, "w-1"), ["PUT", `${H}/bindings?wake_operation=w-1`, { endpoint: 1, bindings: [] }]],
    ["ICD unregister", (c) => c.unregisterNodeIcd(N, undefined, "w-1"), ["POST", `${H}/icd/unregister?wake_operation=w-1`, {}]],
    ["waiting requests", (c) => c.listWakeOperations(), ["GET", "/controller/wake/operations", undefined]],
    ["a waiting request", (c) => c.getWakeOperation("w-1"), ["GET", "/controller/wake/operations/w-1", undefined]],
    ["cancel a waiting request", (c) => c.cancelWakeOperation("w-1"), ["DELETE", "/controller/wake/operations/w-1", undefined]],
  ];
  it.each(cases)("%s", async (_name, ask, want) => {
    expect(await sent(ask)).toEqual(want);
  });
});

describe("a check whose limit is below what the server takes", () => {
  it("tells when its request is over, which the caller's signal still ends", async () => {
    let signal: AbortSignal | null | undefined;
    const ctrl = new AbortController();
    const client = createClient("/api/v1", (_url, init) => ((signal = init?.signal), new Promise((_, no) => signal!.addEventListener("abort", () => no(new Error("aborted"))))));
    const check = client.withSignal(ctrl.signal).checkUpdates().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(31_000);
    let over = false;
    void (await check as NoAnswerError).rest!.then(() => (over = true));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(over).toBe(false);
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect([signal?.aborted, over]).toEqual([true, true]);
  });

  it("goes on at the server while the page has stopped waiting, and is ended past the server's own bound", async () => {
    let signal: AbortSignal | null | undefined;
    const client = createClient("/api/v1", (_url, init) => ((signal = init?.signal), never()));
    const check = client.checkUpdates().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await check).toMatchObject({ reason: "limit", kind: "update_check" });
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(870_000);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signal?.aborted).toBe(true);
  });
});

describe("limits a host sets", () => {
  it("are none where they are not finite, and the client's where they are undefined", async () => {
    for (const list of [Infinity, 2 ** 40]) expect((await givenUp((c) => c.fabrics(), { limits: { list } })).err).toBeUndefined();
    expect((await givenUp((c) => c.fabrics(), { limits: { list: undefined } })).seconds).toBe(30);
  });
});

describe("a client with several signals", () => {
  it("ends its requests with each of them", async () => {
    for (const which of [0, 1]) {
      const ctrls = [new AbortController(), new AbortController()];
      const client = createClient("/api/v1", never).withSignal(ctrls[0].signal).withSignal(ctrls[1].signal);
      const asked = [client.fabrics(), client.status(), client.forNode("kitchen").fabrics()].map((p) => p.catch((e: unknown) => e));
      ctrls[which].abort();
      for (const a of asked) expect(await a).toMatchObject({ reason: "aborted" });
    }
  });
});

describe("a token the host took back", () => {
  it("does not come back with a status that was on its way", async () => {
    let answer!: (r: Response) => void;
    const sent: string[] = [];
    const client = createClient("/api/v1", (url) => (sent.push(url), new Promise((ok) => (answer = ok))));
    client.setToken("old");
    const status = client.status();
    client.setToken(undefined);
    answer(json({ csrf_token: "new", admin: true }));
    await status;
    expect([client.currentToken?.(), sent.length]).toEqual([undefined, 1]);
  });

  it("does not come back with a reload of it either", async () => {
    let answer!: (r: Response) => void;
    const client = createClient("/api/v1", async (url) => {
      if (url.endsWith("/status")) return new Promise((ok) => (answer = ok));
      return json({ code: "forbidden", title: "x", status: 403, type: "x" }, 403);
    });
    client.setToken("old");
    const list = client.fabrics().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    client.setToken(undefined);
    answer(json({ csrf_token: "new" }));
    expect(await list).toBeInstanceOf(ApiError);
    expect(client.currentToken?.()).toBeUndefined();
  });
});
