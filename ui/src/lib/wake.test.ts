// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// Requests that wait for a sleeping device, on a server that runs them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { body, fixture } from "../test/support";
import { createClient, type ControllerEvent, type ControllerStatus, type FabricClient, type WakeOperation, type WakeOperationList } from "./api/client";
import type { ControllerStreamEvent } from "./api/stream";
import { commissionRunOf } from "./commission-run.svelte";
import { createFabricUI } from "./context";
import { linkRemovalOf } from "./pages/controller/links/link-removal.svelte";
import { linkRunOf } from "./pages/controller/links/link-run.svelte";
import type { WakeSubject } from "./wake.svelte";

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

const NODE = "0000000000000011";
const SUBJECT: WakeSubject = { kind: "invoke", node: NODE, nodeName: "Front door", what: "Unlock" };
const invoke = (c: FabricClient, op?: string) => c.invokeCommand(NODE, { endpoint: 1, cluster_hex: "0x0101", command_hex: "0x01" }, op);
const json = (status: number, b?: unknown) => new Response(b === undefined ? null : JSON.stringify(b), { status });
const problem = (status: number, code: string) => json(status, { type: "about:blank", title: code, status, code });
/** The answer the server gave in a contract fixture. */
const recorded = (name: string) => json(fixture(name).response.status, fixture(name).response.body);
const ASLEEP = () => recorded("controller-node.502-asleep");
const LIST = body<WakeOperationList>("controller-wake-operations.200").operations;
const lost = () => Promise.reject(new TypeError("network"));

interface Held {
  id: string;
  signal?: AbortSignal | null;
  answer: (r: Response) => void;
  lose: () => void;
  over?: boolean;
}

async function host(opts: { capability?: boolean; notice?: boolean; operations?: boolean } = {}) {
  const status = body<ControllerStatus>("controller-status.200");
  const h = {
    admin: true,
    capability: opts.capability !== false,
    plain: 0,
    refusal: () => ASLEEP() as Response | Promise<Response>,
    firsts: [] as (AbortSignal | null | undefined)[],
    held: [] as Held[],
    ops: [] as WakeOperation[],
    lists: 0,
    links: 0,
    list: () => json(200, { operations: h.ops }) as Response | Promise<Response>,
    reads: [] as string[],
    /** GET of one operation. */
    read: (id: string): Response | Promise<Response> => {
      const op = h.ops.find((o) => o.wake_operation === id);
      return op ? json(200, op) : recorded("controller-wake-cancel.404");
    },
    cancels: [] as string[],
    cancel: () => recorded("controller-wake-cancel.204") as Response | Promise<Response>,
  };
  let publish: (ev: ControllerStreamEvent) => void = () => {};
  let resync: () => void = () => {};
  const client = createClient("/api/v1", async (input, init) => {
    const url = new URL(String(input), "http://x");
    const path = url.pathname.replace("/api/v1", "");
    if (path === "/controller/status") return json(200, { ...status, csrf_token: undefined, admin: h.admin, capabilities: { ...status.capabilities, commission_operations: opts.operations !== false, wake_operations: h.capability } });
    if (path === "/controller/nodes") return json(200, { nodes: [{ node_id_hex: NODE, node_label: "Porch" }] });
    if (path === "/controller/wake/operations") return h.lists++, h.list();
    if (path.startsWith("/controller/wake/operations/") && init?.method === "DELETE") return h.cancels.push(path.split("/").at(-1)!), h.cancel();
    if (path.startsWith("/controller/links/operations/")) return h.links++, json(200, { progress: { operation: path.split("/").at(-1), phase: "started", seq: 1 } });
    const sent = init?.body ? (JSON.parse(String(init.body)) as { commissioning_id?: string; operation?: string }) : {};
    const long = ["/controller/commission", "/controller/links", "/controller/links/remove", "/controller/links/check", "/controller/updates/check"].includes(path);
    if (path.startsWith("/controller/wake/operations/")) return h.reads.push(path.split("/").at(-1)!), h.read(path.split("/").at(-1)!);
    const id = long ? (sent.commissioning_id ?? sent.operation ?? path) : url.searchParams.get("wake_operation");
    if (id === null) return h.plain++, h.firsts.push(init?.signal), h.refusal();
    return new Promise<Response>((answer, refuse) => {
      const held: Held = { id, signal: init?.signal, answer: (r) => ((held.over = true), answer(r)), lose: () => refuse(new TypeError("network")) };
      h.held.push(held);
      init?.signal?.addEventListener("abort", () => refuse(new DOMException("aborted", "AbortError")));
    });
  });
  const ui = createFabricUI({
    client,
    t: (k, v) => (v && Object.keys(v).length ? `${k} ${JSON.stringify(v)}` : k),
    subscribe: () => () => {},
    subscribeController: (onEvent, onResync) => ((publish = onEvent), (resync = onResync ?? (() => {})), () => {}),
  });
  const unmount = opts.notice === false ? () => {} : ui.wake.mount();
  await Promise.all([ui.controller.loadStatus(), ui.controller.loadNodes()]);
  ui.controller.connect();
  await wait();
  const op = (id: string, more: Partial<WakeOperation> = {}): WakeOperation => ({
    ...body<WakeOperation>("controller-wake-operation.200"), wake_operation: id, kind: "invoke", node_id_hex: NODE, started_at: new Date().toISOString(), left_seconds: 600, ...more,
  });
  const ended = (id: string, more: Partial<WakeOperation> = {}): WakeOperation => ({
    ...LIST.find((o) => o.phase === "succeeded")!, wake_operation: id, node_id_hex: NODE, im_status: 0, started_at: new Date().toISOString(), ended_at: new Date().toISOString(), ...more,
  });
  const event = (data: ControllerEvent) => publish({ type: "wake_progress", data } as ControllerStreamEvent);
  /** Runs request; its end as a value, so nothing stays unhandled. */
  const run = (request: (c: FabricClient, op?: string) => Promise<unknown> = invoke, subject = SUBJECT, settle?: () => void) => {
    const r = { value: undefined as unknown, err: undefined as unknown, over: false };
    void ui.wake.run(subject, request, settle).then((v) => ((r.value = v), (r.over = true)), (e: unknown) => ((r.err = e), (r.over = true)));
    return r;
  };
  /** One that waits. */
  const waiting = async (settle?: () => void) => {
    const r = run(invoke, SUBJECT, settle);
    await wait();
    ui.wake.entries.at(-1)!.wait();
    await wait();
    return { r, id: ui.wake.entries.at(-1)!.id };
  };
  const entry = () => ui.wake.entries.at(-1)!;
  return { ui, wake: ui.wake, h, op, ended, event, run, waiting, entry, unmount, resync: () => resync() };
}

describe("a request to a sleeping device", () => {
  it.each([
    ["no notice is mounted", { notice: false }],
    ["the server has no such operations", { capability: false }],
  ])("is refused, and asks for no wait, where %s", async (_, opts) => {
    const { wake, h, run } = await host(opts);
    const r = run();
    await wait(60_000);
    expect(wake.offers).toBe(false);
    expect(r.err).toMatchObject({ problem: { code: "node_asleep" } });
    expect(wake.told(r.err)).toBe(false);
    expect([h.plain, h.held.length, h.lists, wake.entries.length]).toEqual([1, 0, 0, 0]);
  });

  it("waits only when told to, as one request with an id, and the page gets its answer", async () => {
    const { wake, h, run, entry } = await host();
    const r = run();
    await wait(60_000);
    expect(entry()).toMatchObject({ state: "offered", own: true, subject: SUBJECT, left: null });
    expect(entry().refusal).toContain("controller.asleep.refused_until");
    expect([r.over, h.held.length]).toEqual([false, 0]);
    const { id } = entry();
    entry().wait();
    entry().wait();
    await wait();
    expect(h.held.map((x) => x.id)).toEqual([id]);
    expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(entry()).toMatchObject({ id, state: "waiting", left: 900 });
    await wait(61_000);
    expect(entry().left).toBe(839);
    h.held[0].answer(json(200, { status: 0, response: { a: 1 } }));
    await wait();
    expect(r.value).toMatchObject({ response: { a: 1 } });
    expect(entry()).toMatchObject({ state: "ended", left: null, outcome: { ok: true, sent: true, text: "wake.succeeded" } });
    expect(wake.entries).toHaveLength(1);
    await wait(899_000);
    expect(wake.entries).toHaveLength(1);
    await wait(2_000);
    expect(wake.entries).toHaveLength(0);
  });

  it("is no success when the device answered with an error", async () => {
    const { h, waiting, entry } = await host();
    await waiting();
    h.held[0].answer(json(200, { status: 0x7e }));
    await wait();
    expect(entry().outcome).toEqual({ ok: false, sent: true, text: 'wake.rejected {"status":"0x7E"}' });
  });

  it("turned down, is refused and the page shows nothing", async () => {
    const { wake, h, run, entry } = await host();
    const r = run();
    await wait();
    entry().dismiss();
    await wait();
    expect(r.err).toMatchObject({ problem: { code: "node_asleep" } });
    expect(wake.told(r.err)).toBe(true);
    expect([wake.entries.length, h.held.length]).toEqual([0, 0]);
  });

  it("passes every other failure on", async () => {
    const { wake, run } = await host();
    const r = run(() => Promise.reject(new Error("other")));
    await wait();
    expect(r.err).toMatchObject({ message: "other" });
    expect(wake.told(r.err)).toBe(false);
    expect(wake.entries).toEqual([]);
  });

  it("is offered once per device, and not while one waits for it", async () => {
    const { wake, h, run, waiting, entry } = await host();
    const first = run();
    await wait();
    await waiting();
    expect(wake.told(first.err)).toBe(true);
    expect(wake.entries).toHaveLength(1);
    for (let i = 0; i < 2; i++) {
      const second = run();
      await wait();
      expect(wake.told(second.err)).toBe(true);
    }
    expect(wake.entries.map((e) => e.state)).toEqual(["waiting", "ended"]);
    expect(entry().outcome).toEqual({ ok: false, sent: false, text: "wake.busy" });
    const other = run(invoke, { ...SUBJECT, node: "0000000000000012" });
    await wait();
    expect(other.over).toBe(false);
    expect(entry().state).toBe("offered");
    expect(h.held).toHaveLength(1);
  });

  it.each([
    ["wake_cancelled", recorded("controller-node.409-wake-cancelled"), "wake.nothing_sent"],
    ["wake_node_gone", recorded("controller-node.409-wake-node-gone"), "wake.node_gone"],
    ["wake_node_busy", recorded("controller-node.409-wake-busy"), "wake.busy"],
    ["wake_too_many_operations", problem(409, "wake_too_many_operations"), "wake.too_many"],
  ])("ends with %s in the notice's words, unsent", async (_, answer, text) => {
    const { wake, h, waiting, entry } = await host();
    const { r } = await waiting();
    h.held[0].answer(answer);
    await wait();
    expect(entry().outcome).toEqual({ ok: false, sent: false, text });
    expect(wake.told(r.err)).toBe(true);
  });

  it("asleep again when it was asked, is not said to be unsent", async () => {
    const { h, waiting, entry } = await host();
    const { id } = await waiting();
    // No event told that it was sent.
    h.read = h.list = () => lost();
    h.held[0].answer(ASLEEP());
    await wait(1_000);
    expect(entry()).toMatchObject({ state: "waiting" });
    expect(entry().outcome).toBeUndefined();
    const op = { ...LIST.find((o) => o.problem?.code === "node_asleep")!, wake_operation: id };
    h.ops = [{ ...op, sent: true }];
    h.list = () => json(200, { operations: h.ops });
    await wait(16_000);
    expect(entry().outcome).toEqual({ ok: false, sent: true, text: 'wake.failed {"reason":"The device is asleep"}' });

    const next = await waiting();
    h.ops = [{ ...op, wake_operation: next.id }];
    h.read = (id) => json(200, h.ops.find((o) => o.wake_operation === id));
    h.held[1].answer(ASLEEP());
    await wait();
    expect(entry().outcome).toEqual({ ok: false, sent: false, text: "wake.expired" });
  });

  it("another failure says of the operation whether it was sent, and only the title where that is not known", async () => {
    const { h, op, ended, event, waiting, entry } = await host();
    const failed = (id: string, sent: boolean) => ended(id, { phase: "failed", sent, problem: { type: "x", title: "stopping", status: 503, code: "service_unready" } });
    const detailed = () => json(503, { type: "x", title: "stopping", status: 503, code: "service_unready", detail: "nothing was sent" });
    for (const [sent, text] of [[true, "wake.failed"], [false, "wake.failed_unsent"]] as const) {
      const { id } = await waiting();
      if (sent) event({ ...op(id), seq: 2, sent: true } as ControllerEvent);
      h.ops = [failed(id, sent)];
      h.held.at(-1)!.answer(detailed());
      await wait();
      expect(entry().outcome).toEqual({ ok: false, sent, text: `${text} {"reason":"stopping"}` });
    }
    // The server has no such operation: it refused the request before.
    await waiting();
    h.ops = [];
    h.held.at(-1)!.answer(detailed());
    await wait();
    expect(entry().outcome).toEqual({ ok: false, sent: null, text: 'wake.failed {"reason":"stopping"}' });
  });
});

describe("a cancel", () => {
  it("that came in time sent nothing", async () => {
    const { wake, h, waiting, entry } = await host();
    const { r, id } = await waiting();
    expect(await entry().cancel()).toBe("nothing_sent");
    await wait();
    expect(h.cancels).toEqual([id]);
    expect(entry()).toMatchObject({ state: "ended", outcome: { ok: false, sent: false, text: "wake.nothing_sent" } });
    expect(wake.told(r.err)).toBe(true);
    entry().dismiss();
    expect(wake.entries).toEqual([]);
  });

  it("that came too late leaves the result to come", async () => {
    const { h, waiting, entry } = await host();
    const { r } = await waiting();
    h.cancel = () => recorded("controller-wake-cancel.409");
    expect(await entry().cancel()).toBe("already_sent");
    expect(entry()).toMatchObject({ state: "sent", left: null });
    expect(await entry().cancel()).toBe("already_sent");
    expect(h.cancels).toHaveLength(1);
    h.held[0].answer(json(200, { status: 0 }));
    await wait();
    expect(r.value).toEqual({ status: 0 });
    expect(entry().outcome?.ok).toBe(true);
  });

  it.each([
    ["got no answer", () => lost()],
    ["came before the request itself", () => recorded("controller-wake-cancel.404")],
  ])("that %s is sent again, three times, and claims nothing", async (_, answer) => {
    const { h, waiting, entry } = await host();
    await waiting();
    h.cancel = answer;
    const first = entry().cancel();
    await wait(60_000);
    expect(await first).toBe("unknown");
    expect(h.cancels).toHaveLength(3);
    expect(entry().state).toBe("waiting");
    h.cancel = () => (h.cancels.length < 5 ? lost() : json(204));
    const again = entry().cancel();
    await wait(60_000);
    expect(await again).toBe("nothing_sent");
  });

  it("of one the server does not know any more does not say that nothing was sent", async () => {
    const { h, op, resync, entry } = await host();
    h.ops = [op("other")];
    resync();
    await wait();
    h.cancel = () => recorded("controller-wake-cancel.404");
    expect(await entry().cancel()).toBe("unknown");
    expect(entry()).toMatchObject({ state: "ended", outcome: { ok: false, sent: null, text: "wake.unknown" } });
  });
});

describe("a waiting request", () => {
  it.each([
    ["was lost", (x: Held) => x.lose()],
    ["ended at a proxy", (x: Held) => x.answer(new Response("<html>gateway timeout</html>", { status: 504 }))],
  ])("goes on when its connection %s", async (_, lose) => {
    const { wake, h, op, ended, waiting, entry } = await host();
    const { r, id } = await waiting();
    h.ops = [op(id, { left_seconds: 500 })];
    lose(h.held[0]);
    await wait();
    expect(wake.told(r.err)).toBe(true);
    expect(entry()).toMatchObject({ id, state: "waiting", left: 500, own: true, subject: SUBJECT });
    h.ops = [ended(id)];
    await wait(16_000);
    expect(entry()).toMatchObject({ state: "ended", outcome: { ok: true, sent: true } });
    const { lists } = h;
    await wait(120_000);
    expect(h.lists).toBe(lists);
  });

  it("is not known to be unsent when the server has lost it, and comes back when it has not", async () => {
    const { h, op, resync, waiting, entry } = await host();
    const { id } = await waiting();
    h.held[0].lose();
    await wait();
    expect(entry()).toMatchObject({ state: "ended", outcome: { ok: false, sent: null, text: "wake.unknown" } });
    h.ops = [op(id)];
    resync();
    await wait();
    expect(entry()).toMatchObject({ id, state: "waiting", left: 600 });
    expect(entry().outcome).toBeUndefined();
  });

  it("keeps waiting while the server cannot be asked", async () => {
    const { h, waiting, entry } = await host();
    await waiting();
    h.list = () => lost();
    h.held[0].lose();
    await wait(120_000);
    expect(entry().state).toBe("waiting");
  });

  it("counts down by a clock that is not set", async () => {
    const { waiting, entry } = await host();
    await waiting();
    vi.setSystemTime(Date.now() + 3_600_000);
    await wait(1_000);
    expect(entry().left).toBe(899);
  });

  it("outlives the notice", async () => {
    const { wake, h, unmount, waiting, entry } = await host();
    await waiting();
    unmount();
    unmount();
    expect(wake.offers).toBe(false);
    expect(h.held[0].signal?.aborted).toBeFalsy();
    wake.mount();
    expect(wake.offers).toBe(true);
    expect(entry().state).toBe("waiting");
  });
});

describe("the end the server tells while the request is open", () => {
  const kinds = [
    ["invoke", 0, { ok: true, sent: true, text: "wake.succeeded" }, "wake.succeeded_no_answer"],
    ["invoke", 0x7e, { ok: false, sent: true, text: 'wake.rejected {"status":"0x7E"}' }, 'wake.rejected {"status":"0x7E"}'],
    ["window_open", undefined, { ok: true, sent: true, text: "wake.succeeded" }, "wake.window_codes_lost"],
  ] as const;

  it.each(kinds)("ends the entry of %s (status %s), and a request that stays silent after it", async (kind, im_status, outcome, text) => {
    const { ui, h, op, ended, event, run, entry } = await host();
    const r = run(kind === "invoke" ? invoke : (c, op) => c.openNodeWindow(NODE, 180, op), { ...SUBJECT, kind });
    await wait();
    const { id } = entry();
    entry().wait();
    await wait();
    event({ ...op(id, { kind }), seq: 2, sent: true } as ControllerEvent);
    h.ops = [ended(id, { kind, im_status })];
    event(h.ops[0] as ControllerEvent);
    await wait();
    expect(h.reads).toEqual([id]);
    expect(entry()).toMatchObject({ state: "ended", outcome });
    expect([r.over, ui.controller.held.room]).toEqual([false, true]);
    await wait(6_000);
    expect(h.held[0].signal?.aborted).toBe(true);
    expect(r.over).toBe(true);
    expect(entry().outcome?.text).toBe(text);
  });

  it("leaves the answer a few seconds to come", async () => {
    const { h, ended, event, waiting, entry } = await host();
    const { r, id } = await waiting();
    h.ops = [ended(id)];
    event(h.ops[0] as ControllerEvent);
    await wait(2_000);
    h.held[0].answer(json(200, { status: 0, response: { a: 1 } }));
    await wait(10_000);
    expect(r.value).toMatchObject({ response: { a: 1 } });
    expect(entry().outcome).toEqual({ ok: true, sent: true, text: "wake.succeeded" });
  });

  it("is read until the server says it", async () => {
    const { h, ended, event, waiting, entry } = await host();
    const { id } = await waiting();
    h.read = h.list = () => lost();
    event(ended(id) as ControllerEvent);
    await wait(20_000);
    expect(entry().state).not.toBe("ended");
    h.ops = [ended(id)];
    h.list = () => json(200, { operations: h.ops });
    await wait(16_000);
    expect(entry()).toMatchObject({ state: "ended", outcome: { ok: true } });
  });

  it("learnt from the list, leaves room for others", async () => {
    const { ui, h, ended, resync, run, entry } = await host();
    const nodes = ["A1", "A2", "A3"].map((n) => `00000000000000${n}`);
    for (const node of nodes.slice(0, 2)) {
      run((c, op) => c.openNodeWindow(node, 180, op), { ...SUBJECT, kind: "window_open", node });
      await wait();
      h.ops.push(ended(entry().id, { kind: "window_open", node_id_hex: node, im_status: undefined }));
      entry().wait();
      await wait();
    }
    expect(ui.controller.held.room).toBe(false);
    resync();
    await wait(6_000);
    expect(ui.controller.held.room).toBe(true);
    run(invoke, { ...SUBJECT, node: nodes[2] });
    await wait();
    expect(entry().state).toBe("offered");
  });
});

describe("what a request settles", () => {
  const SENT = { ok: json(200, { status: 0 }), refused: json(200, { status: 0x7e }) };

  it("is settled before the answer, also of a device that was awake", async () => {
    const { h, run, waiting } = await host();
    const order: string[] = [];
    h.refusal = () => SENT.ok.clone();
    const r = run((c, op) => invoke(c, op), SUBJECT, () => order.push(`settled ${r.over}`));
    await wait();
    h.refusal = () => SENT.refused.clone();
    run(invoke, SUBJECT, () => order.push("refused"));
    await wait();
    h.refusal = ASLEEP;
    const w = await waiting(() => order.push(`settled ${w.r.over}`));
    expect(order).toEqual(["settled false"]);
    h.held[0].answer(SENT.ok.clone());
    await wait();
    await wait(20_000);
    expect(order).toEqual(["settled false", "settled false"]);
  });

  it("is settled once where only the operation tells the end", async () => {
    const { h, op, ended, event, resync, waiting } = await host();
    const settle = vi.fn();
    const { id } = await waiting(settle);
    h.held[0].lose();
    await wait();
    // Not known for a while.
    expect(settle).not.toHaveBeenCalled();
    h.ops = [op(id)];
    resync();
    await wait();
    h.ops = [ended(id)];
    event(h.ops[0] as ControllerEvent);
    resync();
    await wait(60_000);
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it("stays as it is after a failure, a cancel and a sign-out", async () => {
    const { ui, h, ended, event, waiting, entry } = await host();
    const settle = vi.fn();
    let { id } = await waiting(settle);
    h.ops = [ended(id, { im_status: 0x7e })];
    event(h.ops[0] as ControllerEvent);
    await wait(6_000);
    await waiting(settle);
    await entry().cancel();
    ({ id } = await waiting(settle));
    ui.reset();
    await ui.controller.loadStatus();
    h.ops = [ended(id)];
    event(h.ops[0] as ControllerEvent);
    await wait(6_000);
    expect(entry()).toMatchObject({ id, own: false, state: "ended" });
    expect(settle).not.toHaveBeenCalled();
  });

  it("that fails does not take the answer along", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const { h, waiting, entry } = await host();
    const { r } = await waiting(() => {
      throw new Error("draft");
    });
    h.held[0].answer(SENT.ok.clone());
    await wait();
    expect(r.value).toEqual({ status: 0 });
    expect(entry().outcome?.ok).toBe(true);
    expect(said).toHaveBeenCalledTimes(1);
    said.mockRestore();
  });
});

describe("the server's list", () => {
  it("is shown as the server recorded it", async () => {
    const { wake, h, resync } = await host();
    h.ops = LIST;
    resync();
    await wait();
    expect(wake.entries.map((e) => [e.id, e.state, e.left, e.outcome])).toEqual([
      ["op-sent", "ended", null, { ok: false, sent: true, text: 'wake.rejected {"status":"0x81"}' }],
      ["op-expired", "ended", null, { ok: false, sent: false, text: "wake.expired" }],
      ["op-waiting", "waiting", 870, undefined],
    ]);
  });

  it("shows after a reload what runs and what ended, whoever began it", async () => {
    const { wake, h, op, ended, resync } = await host();
    expect(h.lists).toBe(1);
    h.ops = [op("run", { endpoint: 1, cluster_hex: "0x0101", member_hex: "0x01" }), ended("new", { kind: "write", started_at: "2099-01-01T00:00:00Z" }), ended("old", { kind: "interview", started_at: "2026-01-01T00:00:00Z" })];
    resync();
    await wait();
    expect(wake.entries.map((e) => [e.id, e.state, e.own])).toEqual([["old", "ended", false], ["run", "waiting", false], ["new", "ended", false]]);
    const run = wake.entries.find((e) => e.id === "run")!;
    expect(run).toMatchObject({ left: 600, subject: { kind: "invoke", node: NODE, nodeName: "Porch", what: 'wake.kind.invoke {"endpoint":1,"cluster":"0x0101","member":"0x01"}' } });
    wake.entries.find((e) => e.id === "old")!.dismiss();
    resync();
    await wait();
    expect(wake.entries.map((e) => e.id)).not.toContain("old");
  });

  it("is read on an event of one unknown here, and every 15 s while one runs", async () => {
    const { wake, h, op, ended, event } = await host();
    h.ops = [op("x")];
    event(op("x") as ControllerEvent);
    await wait();
    expect(wake.entries.map((e) => e.id)).toEqual(["x"]);
    const { lists } = h;
    await wait(60_000);
    expect(h.lists - lists).toBeGreaterThanOrEqual(4);
    expect(h.lists - lists).toBeLessThanOrEqual(8);
    h.ops = [ended("x")];
    event(ended("x") as ControllerEvent);
    await wait();
    expect(wake.entries[0].state).toBe("ended");
  });

  it("does not take a held request for lost", async () => {
    const { resync, waiting, entry } = await host();
    await waiting();
    resync();
    await wait(60_000);
    expect(entry().state).toBe("waiting");
  });

  it.each(["event", "cancel"])("read before the send does not take back what the %s told since", async (by) => {
    const { h, op, event, resync, waiting, entry } = await host();
    const { id } = await waiting();
    let answer: (r: Response) => void = () => {};
    h.list = () => new Promise<Response>((r) => (answer = r));
    resync();
    await wait();
    if (by === "event") {
      event({ ...op(id), seq: 2, sent: true, cancellable: false } as ControllerEvent);
    } else {
      h.cancel = () => recorded("controller-wake-cancel.409");
      await entry().cancel();
    }
    answer(json(200, { operations: [op(id)] }));
    await wait();
    expect(entry()).toMatchObject({ state: "sent", left: null });
  });

  it("is not taken back by an event that comes late", async () => {
    const { h, op, event, resync, entry } = await host();
    h.ops = [op("x", { seq: 2, sent: true, cancellable: false, left_seconds: undefined })];
    resync();
    await wait();
    event(op("x") as ControllerEvent);
    await wait();
    expect(entry()).toMatchObject({ state: "sent", left: null });
  });

  it("says that the window's page had left, also to one that heard no event", async () => {
    const { h, resync, entry } = await host();
    h.ops = [body<WakeOperation>("controller-wake-operation.200-unattended")];
    resync();
    await wait();
    expect(entry().outcome).toEqual({ ok: false, sent: false, text: "wake.unattended" });
  });
});

describe("the connections the browser has", () => {
  const nodes = [1, 2, 3].map((n) => `00000000000000A${n}`);
  async function several(opts: { operations?: boolean } = {}) {
    const x = await host(opts);
    /** The n-th device's request, which waits; seen: the server's event tells so. */
    const begin = async (n: number, more: { kind?: WakeSubject["kind"]; seen?: boolean } = {}) => {
      const kind = more.kind ?? "invoke";
      const r = x.run(kind === "window_open" ? (c, op) => c.openNodeWindow(nodes[n], 180, op) : invoke, { ...SUBJECT, kind, node: nodes[n] });
      await wait();
      const { id } = x.entry();
      x.entry().wait();
      await wait();
      const op = x.op(id, { kind, node_id_hex: nodes[n] });
      if (x.entry().state === "waiting") x.h.ops.push(op);
      if (more.seen !== false) x.event(op as ControllerEvent);
      return { r, id };
    };
    const open = () => x.h.held.filter((h) => !h.signal?.aborted && !h.over).map((h) => h.id);
    const at = (id: string) => x.wake.entries.find((e) => e.id === id)!;
    return { ...x, begin, open, at };
  }

  it("are never held by more than two: the oldest goes on without its request", async () => {
    const { wake, h, ended, event, begin, open, at } = await several();
    const a = await begin(0);
    const b = await begin(1);
    expect(a.r.over).toBe(false);
    const c = await begin(2);
    expect(open()).toEqual([b.id, c.id]);
    expect([wake.told(a.r.err), wake.released(a.r.err), wake.released(b.r.err)]).toEqual([true, true, false]);
    expect(h.cancels).toEqual([]);
    expect(at(a.id).state).toBe("waiting");
    expect(at(a.id).outcome).toBeUndefined();
    h.ops[0] = ended(a.id);
    event(h.ops[0] as ControllerEvent);
    await wait();
    expect(at(a.id).outcome).toEqual({ ok: true, sent: true, text: "wake.succeeded_no_answer" });
    expect(at(c.id).state).toBe("waiting");
  });

  it("are not taken from one the server has not shown yet", async () => {
    const { h, begin, open, at, op, run, entry } = await several();
    h.list = () => lost();
    const a = await begin(0, { seen: false });
    const b = await begin(1, { seen: false });
    const c = run(invoke, { ...SUBJECT, node: nodes[2] });
    await wait();
    expect(open()).toEqual([a.id, b.id]);
    expect(entry()).toMatchObject({ state: "ended", outcome: { ok: false, sent: false, text: "wake.no_room" } });
    expect(c.over).toBe(true);
    expect(at(a.id).state).toBe("waiting");
    // A channel without the events: the list shows them.
    h.list = () => json(200, { operations: [op(a.id, { node_id_hex: nodes[0] }), op(b.id, { node_id_hex: nodes[1] })] });
    run(invoke, { ...SUBJECT, node: nodes[2] });
    await wait();
    expect(entry().state).toBe("offered");
    entry().wait();
    await wait();
    expect(open()).toEqual([b.id, entry().id]);
  });

  it("are not taken from a window's request, and nothing is offered when none can be", async () => {
    const { wake, h, begin, open, run, entry } = await several();
    const a = await begin(0, { kind: "window_open" });
    const b = await begin(1);
    const c = await begin(2);
    expect(open()).toEqual([a.id, c.id]);
    expect(wake.released(b.r.err)).toBe(true);
    h.held.find((x) => x.id === c.id)!.answer(json(200, { status: 0 }));
    await wait();
    const d = await begin(2, { kind: "window_open" });
    expect(open()).toEqual(expect.arrayContaining([a.id, d.id]));
    const e = run(invoke, { ...SUBJECT, node: "00000000000000A9" });
    await wait();
    expect(wake.told(e.err)).toBe(true);
    expect(entry().outcome).toEqual({ ok: false, sent: false, text: "wake.no_room" });
  });

  it("are looked at again when the user says wait", async () => {
    const { begin, open, run, entry, h } = await several();
    const r = run(invoke, { ...SUBJECT, node: "00000000000000A9" });
    await wait();
    const offer = entry();
    await begin(0, { kind: "window_open" });
    await begin(1, { kind: "window_open" });
    offer.wait();
    await wait();
    expect(r.over).toBe(true);
    expect(open()).toHaveLength(2);
    expect(h.held).toHaveLength(2);
  });

  it("count a commissioning, which is let go of and followed as well", async () => {
    const { ui, h, begin, open } = await several();
    const run = commissionRunOf(ui.client, ui.controller);
    const over = run.start({ code: "34970112332" });
    await wait();
    const commissioning = (data: object) => ui.controller.applyEvent({ type: "commissioning_progress", data: { commissioning_id: run.id!, ...data } } as never);
    const a = await begin(0);
    commissioning({ phase: "started", seq: 1, cancellable: true });
    const b = await begin(1);
    expect(open()).toEqual([a.id, b.id]);
    await over;
    expect([run.phase, run.lost, run.cancellable]).toEqual(["running", false, true]);
    commissioning({ phase: "succeeded", seq: 2, cancellable: false, node_id_hex: NODE });
    expect([run.phase, run.progress?.nodeIdHex]).toEqual(["succeeded", NODE]);
    const again = run.start({ code: "34970112332" });
    await wait();
    expect(open()).toEqual([b.id, run.id]);
    h.held.at(-1)!.answer(problem(502, "node_error"));
    await again;
  });

  const SOURCE = { node_id_hex: NODE, endpoint: 1 };
  const TARGETS = [{ node_id_hex: nodes[0], endpoint: 1, clusters_hex: ["0x0006"] }];
  const progress = (operation: string, data: object) => ({ type: "link_progress", data: { operation, ...data } }) as never;

  it("count a link's set-up, which is followed by its id once the server has shown it", async () => {
    const { ui, h, begin, open } = await several();
    const run = linkRunOf(ui.client, ui.controller);
    const over = run.create(SOURCE, TARGETS, { plan: "p", changes: [] } as never);
    await wait();
    const { operation } = run.record!;
    const a = await begin(0);
    ui.controller.applyEvent(progress(operation, { phase: "started", seq: 1 }));
    expect(open()).toEqual([operation, a.id]);
    const b = await begin(1);
    expect(open()).toEqual([a.id, b.id]);
    await over;
    expect([run.phase, run.lost, run.failure, h.cancels.length]).toEqual(["running", false, null, 0]);
    await wait(11_000);
    expect(h.links).toBeGreaterThan(0);
    ui.controller.applyEvent(progress(operation, { phase: "succeeded", seq: 2, result: { unknown_nodes: [], changes: [] } }));
    expect(run.phase).toBe("succeeded");
  });

  it("count a link's removal, which is sent without room and lets go of itself when it can", async () => {
    const { ui, begin, open } = await several();
    const a = await begin(0, { kind: "window_open" });
    const b = await begin(1, { kind: "window_open" });
    const removal = linkRemovalOf(ui.client, ui.controller);
    removal.start([{ source: SOURCE, targets: TARGETS }], () => {});
    await wait();
    const operation = removal.operation!;
    expect(open()).toEqual([a.id, b.id, operation]);
    ui.controller.applyEvent(progress(operation, { phase: "started", seq: 1 }));
    await wait();
    expect(open()).toEqual([a.id, b.id]);
    expect([removal.running, removal.lost, removal.failure]).toEqual([true, false, null]);
  });

  it("count the watch of a link's try, which nothing else tells the end of", async () => {
    const { ui, begin, open, run, entry, h } = await several();
    const watch = ui.controller.checkLinks({ targets: TARGETS, timeout_seconds: 30 });
    const a = await begin(0);
    const b = await begin(1);
    expect(open()).toEqual(["/controller/links/check", b.id]);
    await begin(2, { kind: "window_open" });
    run(invoke, { ...SUBJECT, node: "00000000000000A9" });
    await wait();
    expect(entry().outcome?.text).toBe("wake.no_room");
    h.held[0].answer(json(200, { state: "silent" }));
    expect(await watch).toEqual({ state: "silent" });
    run(invoke, { ...SUBJECT, node: "00000000000000A9" });
    await wait();
    expect(entry().state).toBe("offered");
    expect(a.r.over).toBe(true);
  });

  it("count an update check, closed once the page waits for it no more, and the check runs on", async () => {
    const { ui, h, begin, open } = await several();
    const check = ui.controller.checkUpdates().catch((e: unknown) => e);
    const a = await begin(0);
    const b = await begin(1);
    expect(open()).toEqual(["/controller/updates/check", b.id]);
    await wait(31_000);
    expect(await check).toMatchObject({ reason: "limit" });
    expect(open()).toEqual(["/controller/updates/check", b.id]);
    const c = await begin(2);
    expect(open()).toEqual([b.id, c.id]);
    expect(a.r.over).toBe(true);
    expect(ui.controller.checking).toBe(true);
    ui.controller.applyEvent({ type: "update", data: { update_kind: "check_finished" } } as never);
    expect(ui.controller.checking).toBe(false);
    expect(h.cancels).toEqual([]);
  });

  it("are not taken from an update check that ends with its request, before 0.31.0", async () => {
    const { ui, h, begin, open } = await several({ operations: false });
    void ui.controller.checkUpdates().catch(() => {});
    await wait(31_000);
    await begin(0);
    const b = await begin(1);
    expect(open()).toEqual(["/controller/updates/check", b.id]);
    // Its place is free once it is over, not when the page stopped waiting.
    h.held[0].answer(json(200, { updates: [] }));
    await wait();
    const c = await begin(2);
    expect(open()).toEqual(expect.arrayContaining([b.id, c.id]));
  });
});

describe("a server that no longer has such operations", () => {
  it("leaves no entry without an end: whether it was sent is not known", async () => {
    const { ui, wake, h, op, waiting, run, resync } = await host();
    const { r, id } = await waiting();
    const offered = run(invoke, { ...SUBJECT, node: "0000000000000012" });
    h.ops = [op(id), op("other")];
    resync();
    await wait();
    // Missing for a moment only, the right says nothing of the server.
    h.capability = h.admin = false;
    await ui.controller.loadStatus();
    await wait();
    h.admin = true;
    h.capability = true;
    await ui.controller.loadStatus();
    await wait();
    expect(wake.entries.map((e) => e.state)).toEqual(["waiting", "offered", "waiting"]);

    h.capability = false;
    await ui.controller.loadStatus();
    await wait();
    expect(wake.entries.map((e) => [e.id, e.state, e.outcome])).toEqual([id, "other"].map((x) => [x, "ended", { ok: false, sent: null, text: "wake.unknown" }]));
    expect([h.held[0].signal?.aborted, wake.told(r.err), wake.told(offered.err), h.cancels.length]).toEqual([true, true, true, 0]);
    wake.entries[0].dismiss();
    expect(wake.entries.map((e) => e.id)).toEqual(["other"]);
  });
});

describe("the end of a session", () => {
  it("hides the entries and keeps them for the same user's return", async () => {
    const { ui, wake, h, op, waiting, entry } = await host();
    const { id } = await waiting();
    ui.suspend();
    expect([wake.entries.length, wake.offers]).toEqual([0, false]);
    expect(h.held[0].signal?.aborted).toBeFalsy();
    h.ops = [op(id, { left_seconds: 300 })];
    const { lists } = h;
    await ui.controller.loadStatus();
    await wait();
    expect(h.lists).toBe(lists + 1);
    expect(entry()).toMatchObject({ id, state: "waiting", left: 300 });
  });

  it("signed out, is forgotten here and goes on at the server", async () => {
    const { ui, wake, h, op, run, waiting } = await host();
    const { r } = await waiting();
    const offered = run(invoke, { ...SUBJECT, node: "0000000000000012" });
    await wait();
    ui.reset();
    await wait();
    expect(h.held[0].signal?.aborted).toBe(true);
    expect([wake.told(r.err), wake.told(offered.err), h.cancels.length]).toEqual([true, true, 0]);
    h.ops = [op("seen")];
    await ui.controller.loadStatus();
    await wait();
    expect(wake.entries.map((e) => [e.id, e.own])).toEqual([["seen", false]]);
  });

  it("leaves no offer of the former user to the next one", async () => {
    const { ui, wake, h, run, entry } = await host();
    const nodes = ["A1", "A2", "A3", "A4"].map((n) => `00000000000000${n}`);
    for (const node of nodes.slice(0, 2)) {
      run((c, op) => c.openNodeWindow(node, 180, op), { ...SUBJECT, kind: "window_open", node });
      await wait();
      entry().wait();
      await wait();
    }
    // Refused already, and the list is being read for a free place.
    let late: (r: Response) => void = () => {};
    h.list = () => new Promise<Response>((r) => (late = r));
    const a = run(invoke, { ...SUBJECT, node: nodes[2] });
    await wait();
    // Not refused yet.
    let refuse: (r: Response) => void = () => {};
    h.refusal = () => new Promise<Response>((r) => (refuse = r));
    const b = run(invoke, { ...SUBJECT, node: nodes[3] });
    await wait();
    const answer = late;
    h.held[0].answer(json(200, {}));
    await wait();
    ui.reset();
    h.list = () => json(200, { operations: [] });
    await ui.controller.loadStatus();
    await wait();
    answer(json(200, { operations: [] }));
    refuse(ASLEEP());
    await wait();
    expect(wake.entries).toEqual([]);
    expect([a, b].map((r) => [r.over, wake.told(r.err)])).toEqual([[true, true], [true, true]]);
    expect(h.firsts.at(-1)?.aborted).toBe(true);
  });

  it("without the admin right shows nothing and asks nothing", async () => {
    const { ui, wake, h, waiting } = await host();
    await waiting();
    h.admin = false;
    await ui.controller.loadStatus();
    const { lists } = h;
    await wait(60_000);
    expect([wake.entries.length, h.lists]).toEqual([0, lists]);
  });

  it("closed, the context asks no more", async () => {
    const { ui, h, op, resync } = await host();
    h.ops = [op("x")];
    resync();
    await wait();
    ui.controller.close();
    const { lists } = h;
    await wait(120_000);
    expect(h.lists).toBe(lists);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(1);
  });
});
