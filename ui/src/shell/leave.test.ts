// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Leaving a page with unsaved input, over a history as a browser keeps it:
// happy-dom has none.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLeave } from "./leave";

type Entry = { hash: string; state: unknown };
let entries: Entry[];
let at: number;
let onHash: () => void;
let dirty: boolean;
let shown: string[];
let answers: ((ok: boolean) => void)[];
const discard = vi.fn();
const stayed = vi.fn();

const moved = () => new Promise<void>((r) => setTimeout(r));
async function go(by: number) {
  at += by;
  onHash();
  await moved();
}
async function link(hash: string) {
  entries = [...entries.slice(0, at + 1), { hash, state: null }];
  await go(1);
}
async function answer(ok: boolean) {
  answers.at(-1)!(ok);
  await moved();
  await moved();
}

beforeEach(async () => {
  entries = [{ hash: "#a", state: null }];
  at = 0;
  dirty = false;
  shown = [];
  answers = [];
  discard.mockReset().mockImplementation(() => (dirty = false));
  stayed.mockReset();
  vi.stubGlobal("location", { get hash() { return entries[at].hash; } });
  vi.stubGlobal("history", {
    get state() { return entries[at].state; },
    replaceState: (s: unknown) => (entries[at].state = s),
    go: (by: number) => setTimeout(() => void go(by)),
  });
  onHash = createLeave({
    loses: () => dirty,
    ask: () => new Promise((resolve) => { answers.at(-1)?.(false); answers.push(resolve); }),
    withdraw: () => answers.at(-1)!(false),
    discard,
    show: (to) => shown.push(to),
    stayed,
  });
  await link("#b");
  await link("#c");
  await go(-1);
  shown = [];
  dirty = true;
});
afterEach(() => vi.unstubAllGlobals());

describe("leaving with unsaved input", () => {
  for (const [how, leave] of [
    ["back", () => go(-1)],
    ["forward", () => go(1)],
    ["a link", () => link("#d")],
  ] as const) {
    it(`no after ${how}: the address is the page's again, and the next back works`, async () => {
      await leave();
      expect(answers).toHaveLength(1);
      expect(shown).toEqual([]);
      await answer(false);
      expect(entries[at].hash).toBe("#b");
      expect(at).toBe(1);
      expect(stayed).toHaveBeenCalledTimes(1);
      expect(answers).toHaveLength(1);
      dirty = false;
      await go(-1);
      expect(shown).toEqual(["#a"]);
    });

    it(`yes after ${how}: the input goes, the page changes`, async () => {
      await leave();
      await answer(true);
      expect(discard).toHaveBeenCalledWith("#b");
      expect(shown).toEqual([entries[at].hash]);
    });
  }

  it("going back to the page while it is asked answers with no", async () => {
    await go(1);
    await go(-1);
    await moved();
    expect(answers).toHaveLength(1);
    expect(shown).toEqual([]);
    expect(discard).not.toHaveBeenCalled();
    expect(at).toBe(1);
  });

  it("another address while it is asked asks anew, and no goes all the way back", async () => {
    await link("#d");
    await link("#e");
    expect(answers).toHaveLength(2);
    await answer(false);
    expect(at).toBe(1);
    expect(shown).toEqual([]);
  });

  it("asks nothing where nothing is lost", async () => {
    dirty = false;
    await link("#d");
    expect(answers).toHaveLength(0);
    expect(shown).toEqual(["#d"]);
  });
});
