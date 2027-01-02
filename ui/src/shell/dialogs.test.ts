// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The shell's confirm and create dialogs.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import Harness from "../test/Harness.svelte";
import { testUI } from "../test/support";
import ConfirmDialog from "./ConfirmDialog.svelte";
import NodeCreateDialog from "./NodeCreateDialog.svelte";
import { createConfirm, GUARD_MS } from "./confirm.svelte";

afterEach(cleanup);

describe("a double click does not pass both steps", () => {
  it("ignores a confirmation that comes within the guard of the question being shown", async () => {
    let now = 1000;
    const c = createConfirm(() => now);
    const first = c.ask({ title: "Erase?" });
    now += GUARD_MS + 1;
    // The first click answers the first question; the caller asks the
    // second at once, and the double click's second click lands on it.
    c.answer(true);
    expect(await first).toBe(true);
    const second = c.ask({ title: "Really erase?" });
    now += 80;
    c.answer(true);
    expect(c.current?.title).toBe("Really erase?");
    now += GUARD_MS;
    c.answer(true);
    expect(await second).toBe(true);
  });

  it("lets Cancel through at once", async () => {
    const c = createConfirm(() => 0);
    const q = c.ask({ title: "Erase?" });
    c.answer(false);
    expect(await q).toBe(false);
  });
});

describe("a question whose page is gone", () => {
  it("is answered no; a later question stays", async () => {
    const c = createConfirm(() => 0);
    const page = new AbortController();
    const q = c.ask({ title: "Erase?", signal: page.signal });
    expect(c.current?.title).toBe("Erase?");
    page.abort();
    expect(await q).toBe(false);
    expect(c.current).toBeNull();
    const first = new AbortController();
    const old = c.ask({ title: "First?", signal: first.signal });
    void c.ask({ title: "Second?" });
    expect(await old).toBe(false);
    first.abort();
    expect(c.current?.title).toBe("Second?");
    // Asked by a page already gone: not shown at all.
    expect(await createConfirm(() => 0).ask({ title: "Late?", signal: page.signal })).toBe(false);
  });
});

describe("the shell's dialogs take the focus", () => {
  it("confirm: the focus moves to Cancel, Tab stays inside, Escape answers no, and the focus returns", async () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const answer = vi.fn();
    const { rerender } = render(ConfirmDialog, { current: { title: "Erase?", destructive: true }, answer, cancelLabel: "Cancel", confirmLabel: "OK" });
    const dialog = screen.getByRole("alertdialog");
    expect(document.activeElement).toBe(screen.getByText("Cancel").closest("button"));
    // Tab and Shift+Tab stay inside (the confirm button is not armed yet).
    await fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await fireEvent.keyDown(dialog, { key: "Escape" });
    expect(answer).toHaveBeenCalledWith(false);
    await rerender({ current: null, answer, cancelLabel: "Cancel", confirmLabel: "OK" });
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("create node: the focus moves to the label, Escape closes", async () => {
    const onClose = vi.fn();
    render(Harness, { ui: testUI(), page: NodeCreateDialog, pageProps: { onCreate: async () => {}, onClose } });
    expect(document.activeElement).toBe(screen.getByLabelText("shell.node_create.label"));
    await fireEvent.keyDown(screen.getByTestId("node-create-dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("the create dialog counts the label in characters", () => {
  it("takes 40 characters outside the BMP and refuses 65", async () => {
    render(Harness, { ui: testUI(), page: NodeCreateDialog, pageProps: { onCreate: async () => {}, onClose: () => {} } });
    const field = screen.getByLabelText("shell.node_create.label") as HTMLInputElement;
    expect(Number(field.getAttribute("maxlength"))).toBeGreaterThanOrEqual(128);
    await fireEvent.input(field, { target: { value: "\u{1F3E0}".repeat(40) } });
    expect(screen.getByText("shell.node_create.submit").closest("button")).not.toBeDisabled();
    await fireEvent.input(field, { target: { value: "\u{1F3E0}".repeat(65) } });
    expect(screen.getByText("shell.node_create.submit").closest("button")).toBeDisabled();
  });
});

describe("a question that wants a text typed", () => {
  const typed = { text: "Kitchen", label: "Type Kitchen to confirm" };
  async function ask() {
    vi.useFakeTimers();
    const answer = vi.fn();
    const props = { answer, cancelLabel: "Cancel", confirmLabel: "OK" };
    const v = render(ConfirmDialog, { ...props, current: { title: "Remove?", destructive: true, typed } });
    await vi.advanceTimersByTimeAsync(GUARD_MS);
    return { answer, field: () => screen.getByLabelText<HTMLInputElement>(typed.label), ok: () => screen.getByText("OK").closest("button")!, next: (title: string) => v.rerender({ ...props, current: { title, typed } }) };
  }
  afterEach(() => vi.useRealTimers());

  it("has its button only once the text is there, and answers with it", async () => {
    const { answer, field, ok } = await ask();
    expect(document.activeElement).toBe(field());
    expect(ok()).toBeDisabled();
    await fireEvent.input(field(), { target: { value: "Kitche" } });
    expect(ok()).toBeDisabled();
    await fireEvent.input(field(), { target: { value: " Kitchen " } });
    expect(ok()).toBeEnabled();
    await fireEvent.click(ok());
    expect(answer.mock.calls).toEqual([[" Kitchen "]]);
  });

  it("is confirmed by Enter only when the text matches", async () => {
    const { answer, field } = await ask();
    await fireEvent.submit(field().form!);
    await fireEvent.input(field(), { target: { value: "Kitche" } });
    await fireEvent.submit(field().form!);
    expect(answer).not.toHaveBeenCalled();
    await fireEvent.input(field(), { target: { value: "Kitchen" } });
    await fireEvent.submit(field().form!);
    expect(answer.mock.calls).toEqual([["Kitchen"]]);
  });

  it("starts empty for the next question", async () => {
    const { field, ok, next } = await ask();
    await fireEvent.input(field(), { target: { value: "Kitchen" } });
    await next("Another?");
    await vi.advanceTimersByTimeAsync(GUARD_MS);
    expect(field().value).toBe("");
    expect(ok()).toBeDisabled();
  });
});

describe("the confirm button is armed after the guard", () => {
  it("is disabled while the question is new", async () => {
    vi.useFakeTimers();
    try {
      render(ConfirmDialog, { current: { title: "Erase?" }, answer: () => {}, cancelLabel: "Cancel", confirmLabel: "OK" });
      expect(screen.getByText("OK").closest("button")).toBeDisabled();
      await vi.advanceTimersByTimeAsync(GUARD_MS);
      expect(screen.getByText("OK").closest("button")).not.toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });
});
