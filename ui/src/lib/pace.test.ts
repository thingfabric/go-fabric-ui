// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pace } from "./pace";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A run whose answers come when the test says so. */
function slow() {
  const ends: (() => void)[] = [];
  const run = vi.fn(() => new Promise<void>((res) => ends.push(res)));
  return { run, end: async () => { ends.shift()?.(); await vi.advanceTimersByTimeAsync(0); } };
}

describe("pace", () => {
  it("runs once for a burst, a moment after its first event", async () => {
    const run = vi.fn();
    const p = pace(1000, run);
    for (let i = 0; i < 5; i++) p.moved();
    await vi.advanceTimersByTimeAsync(249);
    expect(run).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("keeps running while events never pause, at most once per interval", async () => {
    const run = vi.fn();
    const p = pace(1000, run);
    for (let t = 0; t < 10_000; t += 25) {
      p.moved();
      await vi.advanceTimersByTimeAsync(25);
    }
    expect(run).toHaveBeenCalledTimes(10);
  });

  it("does not start a run while one is on its way, and then runs once more", async () => {
    const s = slow();
    const p = pace(1000, s.run);
    p.moved();
    await vi.advanceTimersByTimeAsync(250);
    for (let t = 0; t < 4000; t += 100) {
      p.moved();
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(s.run).toHaveBeenCalledTimes(1);
    await s.end();
    expect(s.run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    await s.end();
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.run).toHaveBeenCalledTimes(2);
  });

  it("keeps the interval after a run that ended at once", async () => {
    const run = vi.fn();
    const p = pace(1000, run);
    p.moved();
    await vi.advanceTimersByTimeAsync(250);
    p.moved();
    await vi.advanceTimersByTimeAsync(999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("goes on after stop, and a run from before it starts none", async () => {
    const s = slow();
    const p = pace(1000, s.run);
    p.moved();
    await vi.advanceTimersByTimeAsync(250);
    p.moved();
    p.stop();
    await s.end();
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.run).toHaveBeenCalledTimes(1);
    p.moved();
    await vi.advanceTimersByTimeAsync(250);
    expect(s.run).toHaveBeenCalledTimes(2);
  });

  it("goes on after a run that failed, and says so on the console", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi.fn().mockRejectedValueOnce(new Error("rejected")).mockImplementationOnce(() => {
      throw new Error("thrown");
    });
    const p = pace(1000, run);
    for (let i = 0; i < 3; i++) {
      p.moved();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(run).toHaveBeenCalledTimes(3);
    expect(log.mock.calls.map(([e]) => (e as Error).message)).toEqual(["rejected", "thrown"]);
    log.mockRestore();
  });

  it("does not wait for the burst longer than its interval", async () => {
    const run = vi.fn();
    pace(100, run).moved();
    await vi.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
