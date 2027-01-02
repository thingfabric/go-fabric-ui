// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api/client";
import { inOrder, mayPass, repeat } from "./reads";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("inOrder", () => {
  it("takes an older answer while the newer read is on its way, and none after the newer one", () => {
    const o = inOrder();
    const [a, b, c] = [o.next(), o.next(), o.next()];
    expect([a.take(), c.take(), b.take()]).toEqual([true, true, false]);
    expect([a.newest, c.newest]).toEqual([false, true]);
  });

  it("drops what is on its way", () => {
    const o = inOrder();
    const a = o.next();
    o.drop();
    expect([a.take(), a.newest, o.next().take()]).toEqual([false, false, true]);
  });
});

it("mayPass: a server's own answer is final, a failure on the way is not", () => {
  const problem = (status: number) => new ApiError(status, "x", { code: "x", title: "x", status, type: "x" } as never);
  expect([400, 403, 404, 409, 501].map((s) => mayPass(problem(s)))).toEqual([false, false, false, false, false]);
  expect([500, 502, 503].map((s) => mayPass(problem(s)))).toEqual([true, true, true]);
  expect([mayPass(new ApiError(404, "a proxy's page")), mayPass(new TypeError("network"))]).toEqual([true, true]);
});

describe("repeat", () => {
  it("runs at once and then until it succeeds", async () => {
    const run = vi.fn(async () => run.mock.calls.length === 3);
    await repeat(run).now();
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(run).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("later waits first and does not start twice", async () => {
    const run = vi.fn(async () => true);
    const r = repeat(run, [5000]);
    r.later();
    r.later();
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("stop ends it, a run on its way included", async () => {
    let end = (_: boolean) => {};
    const run = vi.fn(() => new Promise<boolean>((r) => (end = r)));
    const r = repeat(run);
    void r.now();
    r.stop();
    end(false);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("ends with a run that throws, says so, and can be started again", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi.fn(async (): Promise<boolean> => {
      throw new Error("a callback's");
    });
    const r = repeat(run, [1000]);
    await r.now();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledTimes(1);
    r.later();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
    said.mockRestore();
  });

  it("rests while nobody looks, but for a run asked for now", async () => {
    vi.stubGlobal("document", { hidden: true });
    const run = vi.fn(async () => false);
    const r = repeat(run, [1000]);
    await r.now();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run.mock.calls.length).toBeGreaterThan(1);
    r.stop();
  });
});
