// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// A commissioning that outlives its request, its page and its connection.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { body, testUI } from "../test/support";
import { ApiError, NoAnswerError, type CommissioningOperation, type ControllerNodeDetail, type ControllerStatus, type PairingStep } from "./api/client";
import { commissionRunOf } from "./commission-run.svelte";
import { commissionRunKey } from "./controller-store.svelte";

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

const NODE = "0000000000000013";
const error = (status: number, code: string, more: object = {}) =>
  new ApiError(status, code, { type: "about:blank", title: code, status, code, ...more } as never);
const noAnswer = () => new NoAnswerError("network", { kind: "commission", method: "POST", path: "/controller/commission", write: true });
const step = (number: number, phase: PairingStep["phase"]): PairingStep => ({ number, sub: 0, name: `s${number}`, phase });

async function host(opts: { operations?: boolean } = {}) {
  const ui = testUI();
  const s = body<ControllerStatus>("controller-status.200");
  const h = {
    admin: true,
    /** What the server says of an operation; null: it does not know it. */
    op: null as Partial<CommissioningOperation> | null | "down",
    asked: [] as string[],
    posts: [] as string[],
    cancelled: [] as string[],
    answer: (_: string) => {},
    refuse: (_: unknown) => {},
  };
  ui.client.controllerStatus = async () => ({
    ...s,
    csrf_token: undefined,
    admin: h.admin,
    capabilities: { ...s.capabilities, commission_operations: opts.operations !== false },
  });
  ui.client.controllerNodes = async () => ({ nodes: [] });
  ui.client.commission = (req) => {
    h.posts.push(req.commissioning_id!);
    return new Promise((ok, no) => {
      h.answer = (node) => ok({ node: { node_id_hex: node } } as ControllerNodeDetail);
      h.refuse = no;
    });
  };
  ui.client.withSignal = () => ui.client;
  ui.client.commissioningOperation = async (id) => {
    h.asked.push(id);
    if (h.op === "down") throw noAnswer();
    if (h.op === null) throw error(404, "not_found");
    return { commissioning_id: id, seq: 1, started_at: "2027-01-02T00:00:00Z", phase: "started", cancellable: true, steps: [], ...h.op };
  };
  ui.client.cancelCommissioning = async (id) => void h.cancelled.push(id);
  await ui.controller.loadStatus();
  const run = commissionRunOf(ui.client, ui.controller);
  const event = (data: object) => ui.controller.applyEvent({ type: "commissioning_progress", data: { commissioning_id: run.id, ...data } } as never);
  return { ui, run, h, event, controller: ui.controller };
}

describe("a commissioning", () => {
  it("ends with its request's answer, and keeps the problem of a failure", async () => {
    const { run, h, controller } = await host();
    expect(run.phase).toBeNull();
    let over = run.start({ code: "34970112332" });
    expect([run.phase, run.id]).toEqual(["running", h.posts[0]]);
    h.answer(NODE);
    await over;
    expect([run.phase, run.progress?.nodeIdHex]).toEqual(["succeeded", NODE]);
    over = run.start({ code: "34970112332" });
    expect(run.phase).toBe("running");
    h.refuse(error(409, "terms_required", { version: 2 }));
    await over;
    expect([run.phase, run.problem?.version, controller.progress.phase]).toEqual(["failed", 2, "failed"]);
    expect(sessionStorage.length).toBe(0);
  });

  it("is no failure for a proxy that gave up: it goes on, and its end is asked for", async () => {
    const { run, h, event } = await host();
    h.op = { steps: [step(1, "succeeded"), step(2, "started")], seq: 3 };
    const over = run.start({ code: "34970112332" });
    event({ phase: "started", seq: 1, cancellable: true });
    h.refuse(noAnswer());
    await over;
    expect([run.phase, run.lost, run.progress?.steps.length, run.cancellable]).toEqual(["running", false, 2, true]);
    h.op = { phase: "succeeded", seq: 9, cancellable: false, node_id_hex: NODE, warnings: ["not_saved"] };
    await wait(11_000);
    expect([run.phase, run.progress?.nodeIdHex, run.progress?.warnings]).toEqual(["succeeded", NODE, ["not_saved"]]);
    const asked = h.asked.length;
    await wait(120_000);
    expect(h.asked).toHaveLength(asked);
  });

  it("asks for the problem of a failure that only an event told", async () => {
    const { run, h, event } = await host();
    h.op = { seq: 1 };
    const ends: unknown[] = [];
    const over = run.start({ code: "34970112332" }, (end) => ends.push([end.phase, end.problem?.version]));
    h.refuse(noAnswer());
    await over;
    h.op = "down";
    event({ phase: "failed", seq: 2, cancellable: false, detail: "terms_required" });
    await wait();
    expect([run.phase, run.problem]).toEqual(["failed", null]);
    h.op = { phase: "failed", seq: 2, cancellable: false, problem: { type: "x", title: "x", status: 409, code: "terms_required", version: 3 } as never };
    await wait(11_000);
    expect(run.problem?.version).toBe(3);
    expect(ends).toEqual([["failed", undefined], ["failed", 3]]);
    const asked = h.asked.length;
    await wait(120_000);
    expect(h.asked).toHaveLength(asked);
  });

  it("stays failed when the server does not know the problem any more", async () => {
    const { run, h, event } = await host();
    h.op = { seq: 1 };
    const over = run.start({ code: "34970112332" });
    h.refuse(noAnswer());
    await over;
    h.op = null;
    event({ phase: "failed", seq: 2, cancellable: false, detail: "timeout" });
    await wait(120_000);
    expect([run.phase, run.progress?.detail]).toEqual(["failed", "timeout"]);
  });

  it("keeps asking a server that cannot be reached", async () => {
    const { run, h } = await host();
    h.op = "down";
    const over = run.start({ code: "34970112332" });
    h.refuse(noAnswer());
    await over;
    expect([run.phase, run.lost]).toEqual(["running", true]);
    h.op = { phase: "failed", seq: 4, cancellable: false, problem: { type: "x", title: "x", status: 502, code: "commissioning_unconfirmed" } as never };
    await wait(11_000);
    expect([run.phase, run.lost, run.problem?.code]).toEqual(["failed", false, "commissioning_unconfirmed"]);
  });

  it("asks less and less often, not while nobody looks, and not after a close", async () => {
    const { run, h, controller } = await host();
    h.op = "down";
    const over = run.start({ code: "34970112332" });
    h.refuse(noAnswer());
    await over;
    await wait(600_000);
    const before = h.asked.length;
    await wait(600_000);
    expect(h.asked.length - before).toBeLessThanOrEqual(21);
    expect(h.asked.length - before).toBeGreaterThanOrEqual(9);
    let hidden = true;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    const resting = h.asked.length;
    await wait(600_000);
    expect(h.asked).toHaveLength(resting);
    hidden = false;
    await wait(61_000);
    expect(h.asked.length).toBeGreaterThan(resting);
    controller.close();
    const closed = h.asked.length;
    await wait(600_000);
    expect(h.asked).toHaveLength(closed);
  });

  it("ends unknown where the server does not know it, or is one that cannot say", async () => {
    for (const operations of [true, false]) {
      const { run, h, event } = await host({ operations });
      const over = run.start({ code: "34970112332" });
      event({ phase: "started" });
      h.refuse(noAnswer());
      await over;
      expect(run.phase).toBe("unknown");
      expect(h.asked).toHaveLength(operations ? 1 : 0);
      // Its events may still tell.
      event({ phase: "succeeded", node_id_hex: NODE });
      expect(run.phase).toBe("succeeded");
    }
  });

  it("asks for the steps a gap hid, in the numbers of its events too", async () => {
    const { run, h, event, controller } = await host();
    void run.start({ code: "34970112332" });
    event({ phase: "started", seq: 1, cancellable: true });
    h.op = { steps: [step(1, "succeeded"), step(2, "succeeded")], seq: 5 };
    event({ phase: "started", seq: 5, step: step(2, "succeeded"), cancellable: true });
    await wait(0);
    expect(run.progress?.steps).toEqual(h.op.steps);
    h.op = { steps: [step(1, "succeeded"), step(2, "succeeded"), step(3, "started")], seq: 6 };
    controller.resync();
    await wait(0);
    expect(run.progress?.steps).toHaveLength(3);
    // An event the answer told already changes nothing.
    event({ phase: "started", seq: 6, step: step(3, "started"), cancellable: true });
    expect(run.progress?.steps).toHaveLength(3);
  });

  it("is picked up after a reload", async () => {
    const before = await host();
    void before.run.start({ code: "34970112332" });
    const id = before.run.id;
    const { run, h } = await host();
    h.op = { phase: "succeeded", seq: 7, cancellable: false, node_id_hex: NODE };
    expect(run.resume()).toBe(true);
    await wait(0);
    expect([h.asked[0], run.id, run.phase]).toEqual([id, id, "succeeded"]);
    const next = await host();
    expect(next.run.resume()).toBe(false);
  });

  it("keeps no code in the session storage", async () => {
    const { run, ui } = await host();
    void run.start({ code: "34970112332" });
    expect(sessionStorage.getItem(commissionRunKey(ui.client.baseUrl))).toContain(run.id!);
    expect(sessionStorage.getItem(commissionRunKey(ui.client.baseUrl))).not.toContain("34970112332");
  });

  it("is not shown while the admin right is missing, and followed on with it; a sign-out forgets it", async () => {
    const { run, h, event, controller, ui } = await host();
    const over = run.start({ code: "34970112332" });
    event({ phase: "started", seq: 1, cancellable: true });
    h.refuse(noAnswer());
    h.op = {};
    await over;
    h.admin = false;
    await controller.loadStatus();
    const asked = h.asked.length;
    await wait(4000);
    expect([run.phase, run.progress, controller.progress.phase, h.asked.length]).toEqual([null, undefined, "idle", asked]);
    h.admin = true;
    h.op = { phase: "succeeded", seq: 8, cancellable: false, node_id_hex: NODE };
    await controller.loadStatus();
    await wait(11_000);
    expect(run.phase).toBe("succeeded");
    void run.start({ code: "34970112332" });
    ui.reset();
    expect([run.id, sessionStorage.length]).toEqual([null, 0]);
  });

  it("tells its starter the end, and again what is learnt later, but nothing after a sign-out", async () => {
    const { ui, run, h, event } = await host();
    const ends: unknown[] = [];
    const tell = (e: { phase: string; problem: { code: string } | null }) => ends.push([e.phase, e.problem?.code ?? null]);
    void run.start({ code: "34970112332" }, tell);
    event({ seq: 1, phase: "failed", detail: "timeout" });
    h.refuse(error(502, "timeout"));
    await wait(0);
    expect(ends).toEqual([["failed", null], ["failed", "timeout"]]);
    ends.length = 0;
    void run.start({ code: "34970112332" }, tell);
    h.refuse(noAnswer());
    await wait(0);
    event({ seq: 1, phase: "succeeded", node_id_hex: NODE });
    expect(ends).toEqual([["unknown", null], ["succeeded", null]]);
    ends.length = 0;
    void run.start({ code: "34970112332" }, tell);
    ui.reset();
    h.answer(NODE);
    await wait(0);
    expect(ends).toEqual([]);
  });

  it("is cancelled while it can be taken back", async () => {
    const { run, h, event } = await host();
    const over = run.start({ code: "34970112332" });
    expect(run.cancellable).toBe(false);
    event({ phase: "started", seq: 1, cancellable: true });
    expect(run.cancellable).toBe(true);
    h.op = {};
    await run.cancel();
    expect([h.cancelled, run.cancelling]).toEqual([[run.id], true]);
    h.refuse(error(409, "commissioning_cancelled"));
    await over;
    expect([run.phase, run.cancelling, run.problem?.code]).toEqual(["failed", false, "commissioning_cancelled"]);

    const other = await host();
    void other.run.start({ code: "34970112332" });
    other.event({ phase: "started", seq: 1, cancellable: true });
    other.event({ phase: "started", seq: 2, cancellable: false });
    expect(other.run.cancellable).toBe(false);
    other.ui.client.cancelCommissioning = async () => {
      throw error(409, "conflict");
    };
    await expect(other.run.cancel()).rejects.toThrow();
    expect([other.run.phase, other.run.cancelling]).toEqual(["running", false]);
  });

  it("takes a conflict for a failure unless the server knows the id", async () => {
    const { run, h } = await host();
    let over = run.start({ code: "34970112332" });
    h.refuse(error(409, "conflict"));
    await over;
    expect([run.phase, run.problem?.code]).toEqual(["failed", "conflict"]);
    over = run.start({ code: "34970112332" });
    h.op = { seq: 2 };
    h.refuse(error(409, "conflict"));
    await over;
    expect(run.phase).toBe("running");
  });
});

describe("two commissionings at once", () => {
  it("are not mixed", async () => {
    const { controller } = await host();
    const of = (id: string, data: object) => controller.applyEvent({ type: "commissioning_progress", data: { commissioning_id: id, phase: "started", ...data } } as never);
    of("a", {});
    of("a", { step: step(1, "started") });
    of("b", {});
    of("b", { step: step(2, "started") });
    of("b", { phase: "failed", detail: "timeout" });
    expect(controller.progress).toMatchObject({ phase: "started", steps: [step(1, "started")] });
    of("a", { step: step(1, "succeeded") });
    of("a", { phase: "succeeded", node_id_hex: NODE });
    expect(controller.progress).toMatchObject({ phase: "succeeded", steps: [step(1, "succeeded")] });
    of("c", {});
    expect(controller.progress).toMatchObject({ phase: "started", steps: [] });
  });
});

describe("an update check that outlasts its request", () => {
  it("runs until the server says that it has finished", async () => {
    const { controller, ui } = await host();
    ui.client.checkUpdates = async () => {
      throw new NoAnswerError("limit", { kind: "update_check", method: "POST", path: "/controller/updates/check", write: true });
    };
    await expect(controller.checkUpdates()).rejects.toThrow();
    expect(controller.checking).toBe(true);
    controller.applyEvent({ type: "update", data: { update_kind: "check_finished" } } as never);
    expect(controller.checking).toBe(false);
  });
});
