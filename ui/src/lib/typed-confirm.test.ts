// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// A question that wants a text typed is answered with that text: a host's
// dialog that shows a button only confirms nothing.
import { afterEach, expect, it, vi } from "vitest";
import { createClient } from "./api/client";
import { createFabricUI, typedMatches, type Confirm } from "./context";

afterEach(() => vi.restoreAllMocks());

const question = { title: "Remove?", body: "For good.", typed: { text: "Kitchen", label: "Type Kitchen" } };
function host(confirm?: Confirm) {
  const error = vi.fn();
  const none = vi.fn();
  const ui = createFabricUI({ client: createClient("/api/v1", async () => new Response("{}")), toast: { info: none, success: none, error }, confirm, t: (k) => k });
  return { ui, error };
}

it("takes no click for the text, and says that nothing was done", async () => {
  const { ui, error } = host(async () => true);
  expect(await ui.confirm(question)).toBe(false);
  expect(error).toHaveBeenCalledWith("confirm.not_typed");
  expect(await ui.confirm({ title: "Stop?" })).toBe(true);
});

it("compares the text itself", async () => {
  const typed = { text: "" };
  const { ui, error } = host(async () => typed.text);
  typed.text = "kitchen";
  expect(await ui.confirm(question)).toBe(false);
  expect(error).toHaveBeenCalledTimes(1);
  typed.text = "  Kitchen ";
  expect(await ui.confirm(question)).toBe(true);
  expect(error).toHaveBeenCalledTimes(1);
});

it("says nothing when the user says no, or when the page that asked is gone", async () => {
  const no = host(async () => false);
  expect(await no.ui.confirm(question)).toBe(false);
  const page = new AbortController();
  page.abort();
  const gone = host(async () => true);
  expect(await gone.ui.confirm({ ...question, signal: page.signal })).toBe(false);
  for (const e of [no.error, gone.error]) expect(e).not.toHaveBeenCalled();
});

it("asks for it without a host's dialog, too", async () => {
  const prompt = vi.fn((): string | null => "Kitchen");
  vi.stubGlobal("prompt", prompt);
  const { ui } = host();
  expect(await ui.confirm(question)).toBe(true);
  expect(prompt).toHaveBeenCalledWith("Remove?\n\nFor good.\n\nType Kitchen");
  prompt.mockReturnValue(null);
  expect(await ui.confirm(question)).toBe(false);
  vi.unstubAllGlobals();
});

it("matches as the name reads on the page, and never an empty one", () => {
  expect(typedMatches("Wall  Switch", "Wall Switch")).toBe(true);
  expect(typedMatches("Ku\u0308che", "K\u00fcche")).toBe(true);
  expect(typedMatches("Kitchen", "Kitche")).toBe(false);
  expect(typedMatches("  ", "")).toBe(false);
});
