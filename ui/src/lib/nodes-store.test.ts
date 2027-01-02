// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureFetch } from "../test/support";
import { createClient } from "./api/client";
import { createNodesStore } from "./nodes-store.svelte";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const problem = (status: number, code: string) => new Response(JSON.stringify({ code, title: "x", status, type: "x" }), { status });

/** A store whose list answers as the fixture, or as `list` says; a write as `write` says. */
function setup() {
  const ff = fixtureFetch(["nodes.200"]);
  const host: { list?: () => Response; write?: () => Response } = {};
  const reads = () => ff.sent.filter((s) => s.method === "GET").length;
  const nodes = createNodesStore(
    createClient("/api/v1", async (u, i) => {
      if (i?.method !== "GET" && host.write) return host.write();
      const res = await ff.fetch(u, i);
      return host.list ? host.list() : res;
    }),
  );
  return { nodes, host, reads };
}

describe("the node list", () => {
  it("stays when a reload fails, and is read again until it answers", async () => {
    const { nodes, host } = setup();
    await nodes.load();
    const keys = nodes.list.map((n) => n.key);
    expect(keys.length).toBeGreaterThan(0);
    host.list = () => new Response("<html>bad gateway", { status: 502 });
    await nodes.load();
    expect(nodes.list.map((n) => n.key)).toEqual(keys);
    expect(nodes.error).not.toBeNull();
    host.list = () => new Response(JSON.stringify({ nodes: [] }), { status: 200 });
    await vi.advanceTimersByTimeAsync(1000);
    expect([nodes.list, nodes.error]).toEqual([[], null]);
  });

  it("is not loaded by a first read that fails", async () => {
    const { nodes, host } = setup();
    host.list = () => new Response("", { status: 502 });
    await nodes.load();
    expect(nodes.loaded).toBe(false);
    nodes.reset();
  });

  it("is empty on a server without the route, and not asked again", async () => {
    const { nodes, host, reads } = setup();
    host.list = () => problem(404, "not_found");
    await nodes.load();
    expect([nodes.loaded, nodes.list, nodes.error]).toEqual([true, [], null]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(reads()).toBe(1);
  });

  it("takes a plain 404 before the first answer, and a 401, for an answer", async () => {
    for (const [status, loaded] of [[404, true], [401, false]] as const) {
      const { nodes, host, reads } = setup();
      host.list = () => new Response("no", { status });
      await nodes.load();
      expect([nodes.loaded, nodes.error === null]).toEqual([loaded, loaded]);
      await vi.advanceTimersByTimeAsync(600_000);
      expect(reads()).toBe(1);
    }
  });

  it("stays for a proxy's 404 once it was read", async () => {
    const { nodes, host } = setup();
    await nodes.load();
    host.list = () => new Response("no", { status: 404 });
    await nodes.load();
    expect(nodes.list.length).toBeGreaterThan(0);
    expect(nodes.error).not.toBeNull();
    nodes.reset();
  });

  for (const [name, write] of [
    ["create", (n: ReturnType<typeof setup>["nodes"]) => n.create("Garden")],
    ["rename", (n: ReturnType<typeof setup>["nodes"]) => n.rename("kitchen", "Garden")],
    ["remove", (n: ReturnType<typeof setup>["nodes"]) => n.remove("kitchen")],
  ] as const) {
    it(`is read again after a ${name} that failed: the host may have done it`, async () => {
      const { nodes, host, reads } = setup();
      host.write = () => problem(500, "internal");
      await expect(write(nodes)).rejects.toThrow();
      expect(reads()).toBe(1);
    });
  }
});
