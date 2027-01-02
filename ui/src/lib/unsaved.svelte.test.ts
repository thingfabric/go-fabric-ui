// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";
import { createUnsaved, draft, nodeScope, type Unsaved } from "./unsaved.svelte";

const label = (u: Unsaved, was = "Lamp", scope = nodeScope()) =>
  draft(u, { scope, key: "label", initial: () => was, changed: (v, from) => v !== from, name: (v) => `label ${v}` });

describe("unsaved input", () => {
  it("is the same on every visit until it is cleared", () => {
    const u = createUnsaved();
    label(u).value = "Desk";
    const again = label(u);
    expect(again.value).toBe("Desk");
    expect([u.any(), u.names()]).toEqual([true, ["label Desk"]]);
    again.clear();
    expect([again.value, u.any(), u.names()]).toEqual(["Lamp", false, []]);
  });

  it("starts from what is there now when nothing was entered", () => {
    const u = createUnsaved();
    label(u);
    expect(label(u, "Desk").value).toBe("Desk");
  });

  it("asks for and discards one scope only", () => {
    const u = createUnsaved();
    const a = label(u, "A", nodeScope("a"));
    const b = label(u, "B", nodeScope("b"));
    a.value = b.value = "new";
    u.discard(nodeScope("a"));
    expect([u.any(nodeScope("a")), u.any(nodeScope("b")), a.value, b.value]).toEqual([false, true, "A", "new"]);
    u.discard();
    expect([u.any(), b.value]).toEqual([false, "B"]);
  });

  it("is all dropped without a scope, what does not count as unsaved too", () => {
    const u = createUnsaved();
    const onItsWay = draft(u, { scope: "s", key: "code", initial: () => "", changed: () => false, name: () => "code" });
    onItsWay.value = "34970112332";
    u.discard("s");
    expect(onItsWay.value).toBe("34970112332");
    u.discard();
    expect(onItsWay.value).toBe("");
  });

  it("is reactive, for a change inside the value too", () => {
    const u = createUnsaved();
    const seen: boolean[] = [];
    const stop = $effect.root(() => {
      $effect(() => void seen.push(u.any()));
    });
    flushSync();
    const d = draft(u, { scope: "s", key: "k", initial: () => ({ name: "" }), changed: (v) => v.name !== "", name: () => "x" });
    flushSync();
    d.value.name = "typed";
    flushSync();
    u.discard("s");
    flushSync();
    stop();
    expect(seen.at(0)).toBe(false);
    expect(seen).toContain(true);
    expect(seen.at(-1)).toBe(false);
  });
});
