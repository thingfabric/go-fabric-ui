// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The pending selection against what happens meanwhile: a save that takes
// its time, another browser, an item that is gone, a rebuild that failed.
import { describe, expect, it } from "vitest";
import { body, testUI, type TestUI } from "../test/support";
import { ApiError, type Applied, type Item, type ItemList, type Status, type Update } from "./api/client";

const schema = { groups: [], columns: [], fields: [] };
const item = (key: string, over: Partial<Item> = {}): Item => ({
  key,
  name: key,
  group: "g",
  fields: {},
  verdict: { state: "mappable", reason: "" } as unknown as Item["verdict"],
  enabled: false,
  source: "",
  ...over,
});

/** A node store over a host whose list and writes the test sets. */
async function host(opts: { conditional?: boolean } = {}) {
  const ui: TestUI = testUI();
  const h = {
    list: [item("a"), item("b"), item("c")],
    status: {} as Partial<Status>,
    /** What was sent, and how a save answers. */
    saves: [] as Update[][],
    apply: async (sent: Update[]): Promise<Applied> => {
      h.write(sent);
      return { applied: sent.length, reassembled: true };
    },
    write(sent: Update[]) {
      h.list = h.list.map((i) => {
        const u = sent.find((x) => x.key === i.key);
        return u ? { ...i, enabled: u.enabled, name: u.name ?? i.name } : i;
      });
    },
  };
  ui.client.status = async () => ({ ...body<Status>("node-status.200"), ...h.status });
  ui.client.exposureSchema = async () => schema as never;
  ui.client.exposure = async () => ({ items: h.list, ...(opts.conditional && { conditional: true }) }) as ItemList;
  ui.client.applyExposureResult = (sent) => {
    h.saves.push(sent);
    return h.apply(sent);
  };
  ui.client.previewExposure = async (sent) => {
    h.saves.push(sent);
    return { items: [] };
  };
  await ui.node.loadStatus();
  await ui.node.loadExposure();
  const at = (key: string) => ui.node.items.find((i) => i.key === key)!;
  return { ui, node: ui.node, h, at };
}
const refusal = (status: number, code: string, more: object = {}) =>
  new ApiError(status, code, { type: "about:blank", title: code, status, code, ...more } as never);

describe("a save that takes its time", () => {
  async function saving() {
    const x = await host();
    x.node.markDirty(x.at("a"), { enabled: true });
    let answer!: () => void;
    let refuse!: (e: unknown) => void;
    const apply = x.h.apply;
    x.h.apply = (sent) => new Promise((ok, no) => ((answer = () => void apply(sent).then(ok)), (refuse = no)));
    const saved = x.node.saveBulk();
    await Promise.resolve();
    return { ...x, saved, answer: () => answer(), refuse: (e: unknown) => refuse(e), quick: () => (x.h.apply = apply) };
  }

  it("keeps what was changed meanwhile", async () => {
    const { node, at, saved, answer } = await saving();
    expect(node.saving).toBe(true);
    node.markDirty(at("b"), { enabled: true });
    node.markDirty(at("a"), { name: "A" });
    answer();
    expect(await saved).toBe(1);
    expect(node.saving).toBe(false);
    expect([...node.pending.values()].map(({ key, enabled, name }) => ({ key, enabled, name }))).toEqual([
      { key: "a", enabled: true, name: "A" },
      { key: "b", enabled: true, name: undefined },
    ]);
  });

  it("keeps that the change was taken back", async () => {
    const { node, at, saved, answer } = await saving();
    node.markDirty(at("a"), { enabled: false });
    answer();
    await saved;
    expect(at("a").enabled).toBe(true);
    expect(node.pending.get("a")).toMatchObject({ enabled: false });
  });

  it("leaves both changes when it is refused, and none that was taken back", async () => {
    const x = await saving();
    x.node.markDirty(x.at("a"), { name: "A" });
    x.refuse(refusal(400, "invalid_argument"));
    await expect(x.saved).rejects.toThrow();
    expect(x.node.pending.get("a")).toMatchObject({ enabled: true, name: "A" });
    const y = await saving();
    y.node.markDirty(y.at("a"), { enabled: false });
    y.refuse(refusal(400, "invalid_argument"));
    await expect(y.saved).rejects.toThrow();
    expect(y.node.hasDirty).toBe(false);
  });

  it("is followed by a second one, which sends what is pending then", async () => {
    const { node, at, h, saved, answer, quick } = await saving();
    node.markDirty(at("b"), { enabled: true });
    const second = node.saveBulk();
    await Promise.resolve();
    expect(h.saves).toHaveLength(1);
    quick();
    answer();
    await saved;
    await second;
    expect(h.saves.map((s) => s.map((u) => u.key))).toEqual([["a"], ["b"]]);
    expect(node.hasDirty).toBe(false);
  });
});

describe("the next user on the same page", () => {
  async function left() {
    const x = await host();
    x.node.markDirty(x.at("a"), { enabled: true, name: "typed by A" });
    let refuse!: (e: unknown) => void;
    const apply = x.h.apply;
    x.h.apply = () => new Promise((_, no) => (refuse = no));
    const saved = x.node.saveBulk();
    await Promise.resolve();
    const queued = x.node.saveBulk();
    x.ui.reset();
    x.h.apply = apply;
    await x.node.loadStatus();
    await x.node.loadExposure();
    return { ...x, saved, queued, fail: () => refuse(refusal(500, "internal")) };
  }

  it("gets nothing the one before typed by a change, or by taking it back", async () => {
    const { node, at } = await left();
    node.markDirty(at("a"), { enabled: true });
    expect.soft(node.pending.get("a")).toEqual({ key: "a", enabled: true, seen: { enabled: false, name: "a" } });
    node.markDirty(at("a"), { enabled: false });
    expect(node.hasDirty).toBe(false);
  });

  it("gets nothing of it by the save that fails, and the save asked for after that one sends nothing", async () => {
    const { node, at, saved, queued, fail, h } = await left();
    node.markDirty(at("a"), { enabled: true });
    fail();
    await expect(saved).rejects.toThrow();
    expect.soft(node.pending.get("a")).toEqual({ key: "a", enabled: true, seen: { enabled: false, name: "a" } });
    expect.soft(await queued).toBe(0);
    expect(h.saves).toHaveLength(1);
    await node.saveBulk();
    expect(h.saves[1]).toEqual([{ key: "a", enabled: true }]);
  });

  it("does not wait for the save of the one before", async () => {
    const { node, at, h } = await left();
    expect(node.saving).toBe(false);
    node.markDirty(at("b"), { enabled: true });
    expect(await node.saveBulk()).toBe(1);
    expect(h.saves[1].map((u) => u.key)).toEqual(["b"]);
  });
});

describe("another browser", () => {
  it("is not overwritten where the user changed only the name", async () => {
    const { node, h, at } = await host();
    node.markDirty(at("a"), { name: "A" });
    h.list = h.list.map((i) => (i.key === "a" ? { ...i, enabled: true } : i));
    await node.loadExposure();
    await node.saveBulk();
    expect(h.saves[0]).toEqual([{ key: "a", enabled: true, name: "A" }]);
  });

  it("is compared by a server that can, with what the user saw first", async () => {
    const { node, h, at } = await host({ conditional: true });
    node.markDirty(at("a"), { enabled: true });
    node.markDirty(at("a"), { name: "A" });
    await node.saveBulk();
    expect(h.saves[0]).toEqual([{ key: "a", enabled: true, name: "A", seen: { enabled: false, name: "a" } }]);
  });

  it("shows its state after a conflict, and the next save is meant for that", async () => {
    const { node, h, at } = await host({ conditional: true });
    node.markDirty(at("a"), { name: "mine" });
    node.markDirty(at("b"), { enabled: true });
    const theirs = item("a", { name: "theirs" });
    const apply = h.apply;
    h.list = [theirs, ...h.list.slice(1)];
    h.apply = async () => {
      throw refusal(409, "conflict", { items: [theirs] });
    };
    await expect(node.saveBulk()).rejects.toThrow();
    expect(at("a").name).toBe("theirs");
    expect(node.conflicts).toEqual(["a"]);
    expect(node.pending.size).toBe(2);
    h.apply = apply;
    await node.saveBulk();
    expect(h.saves[1].find((u) => u.key === "a")).toEqual({ key: "a", enabled: false, name: "mine", seen: { enabled: false, name: "theirs" } });
    expect([node.conflicts, node.hasDirty]).toEqual([[], false]);
  });
});

describe("an item the host lists no more", () => {
  it("is left out of the save, and can be taken out", async () => {
    const { node, h, at } = await host();
    node.markDirty(at("a"), { enabled: true });
    node.markDirty(at("b"), { enabled: true });
    node.markDirty(at("c"), { enabled: true });
    h.list = [item("b"), item("c", { verdict: { state: "unmappable", reason: "" } as never })];
    await node.loadExposure();
    expect(node.stranded.map(({ key, name, reason }) => ({ key, name, reason }))).toEqual([
      { key: "a", name: "a", reason: "gone" },
      { key: "c", name: "c", reason: "unmappable" },
    ]);
    await node.preview();
    expect(h.saves[0].map((u) => u.key)).toEqual(["b", "c"]);
    node.discardChange("c");
    await node.saveBulk();
    expect(h.saves[1].map((u) => u.key)).toEqual(["b"]);
    expect([...node.pending.keys()]).toEqual(["a"]);
    node.discardChange("a");
    expect([node.hasDirty, node.stranded]).toEqual([false, []]);
  });
});

describe("a selection that is stored and not in effect", () => {
  it("says so for every browser and after a reload, until a rebuild succeeded", async () => {
    const { node, h } = await host();
    expect(node.exposureNotInEffect).toBe(false);
    h.status = { ui_version: "0.38.0", reassemble_failed: true };
    await node.loadStatus();
    expect(node.exposureNotInEffect).toBe(true);
    h.status = { ui_version: "0.38.0" };
    await node.loadStatus();
    expect(node.exposureNotInEffect).toBe(false);
  });

  it("keeps what a save cut short did not store", async () => {
    const { node, h, at } = await host();
    node.markDirty(at("a"), { enabled: true });
    node.markDirty(at("b"), { enabled: true });
    h.apply = async (sent) => {
      h.write(sent.slice(0, 1));
      h.status = { ui_version: "0.38.0", reassemble_failed: true };
      throw refusal(500, "internal", { applied: 1, reassembled: false });
    };
    await expect(node.saveBulk()).rejects.toThrow();
    expect([...node.pending.keys()]).toEqual(["b"]);
    expect(node.exposureNotInEffect).toBe(true);
  });
});
