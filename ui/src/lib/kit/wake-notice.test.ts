// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The notice of the requests that wait for a sleeping device.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../test/Harness.svelte";
import { fakeWake, wakeEntry } from "../../test/fake-wake.svelte";
import { testUI } from "../../test/support";
import { catalogs, createTranslator } from "../i18n";
import type { LiveState } from "../store.svelte";
import type { WakeCancel, WakeEntry } from "../wake.svelte";
import { WakeNotice } from "./index";

afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });
async function show(...entries: WakeEntry[]) {
  const ui = testUI({ t: createTranslator(() => "en") });
  const fake = fakeWake(ui);
  const view = render(Harness, { ui, page: WakeNotice });
  fake.show(...entries);
  if (entries.length > 0) await screen.findAllByTestId("wake-entry");
  return { ...fake, ui, view };
}

describe("WakeNotice", () => {
  it("makes waits possible while it is mounted, and shows nothing without one", async () => {
    const { mount, unmount, view } = await show();
    expect(mount).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("wake-notice").textContent?.trim()).toBe("");
    view.unmount();
    expect(unmount).toHaveBeenCalledTimes(1);
  });

  it("offers to wait, naming request and device, and takes the focus there", async () => {
    const offer = wakeEntry({ state: "offered", left: null, refusal: "The device is asleep. Nothing was sent." });
    await show(offer);
    const card = screen.getByTestId("wake-entry");
    expect(card).toHaveTextContent("Unlock, Front door");
    expect(card).toHaveTextContent("The device is asleep. Nothing was sent.");
    expect(card).toHaveTextContent("15 minutes");
    await waitFor(() => expect(document.activeElement).toBe(card));
    await fireEvent.click(button("Send when it wakes"));
    expect(offer.wait).toHaveBeenCalledTimes(1);
    await fireEvent.click(button("Do not send"));
    expect(offer.dismiss).toHaveBeenCalledTimes(1);
  });

  it("leaves the focus in a dialog that is open", async () => {
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("aria-modal", "true");
    const no = dialog.appendChild(document.createElement("button"));
    no.focus();
    await show(wakeEntry({ state: "offered", left: null }));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(no);
    dialog.remove();
  });

  it("leaves the focus where somebody types", async () => {
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    await show(wakeEntry({ state: "offered", left: null }));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("moves the focus to Cancel once it waits, and on to Close at the end", async () => {
    const fake = await show(wakeEntry({ state: "offered", left: null }));
    button("Send when it wakes").focus();
    fake.show(wakeEntry());
    await waitFor(() => expect(document.activeElement).toBe(button("Cancel")));
    fake.show(wakeEntry({ state: "ended", left: null, outcome: { ok: true, sent: true, text: "Done." } }));
    await waitFor(() => expect(document.activeElement).toBe(button("Close")));
  });

  it("does not pull the focus back when a request ends while the user is elsewhere", async () => {
    const fake = await show(wakeEntry());
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    fake.show(wakeEntry({ state: "ended", left: null, outcome: { ok: true, sent: true, text: "Done." } }));
    await screen.findByText("Done.");
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("counts down where nothing reads it out every second", async () => {
    const fake = await show(wakeEntry({ left: 839 }));
    const left = screen.getByTestId("wake-left");
    expect(left).toHaveTextContent("13:59 left");
    expect(left).toHaveAttribute("aria-live", "off");
    expect(screen.getByTestId("wake-entry")).toHaveTextContent("Nothing has been sent yet");
    fake.show(wakeEntry({ left: 838 }));
    await waitFor(() => expect(left).toHaveTextContent("13:58 left"));
  });

  it("cancels once per answer, and tells a late cancel from one without an answer", async () => {
    let answer: (c: WakeCancel) => void = () => {};
    const entry = wakeEntry({ cancel: vi.fn(() => new Promise<WakeCancel>((r) => (answer = r))) });
    const fake = await show(entry);
    button("Cancel").focus();
    await fireEvent.click(button("Cancel"));
    await fireEvent.click(button("Cancel"));
    expect(entry.cancel).toHaveBeenCalledTimes(1);
    answer("unknown");
    expect(await screen.findByText(/Not known whether it was cancelled/)).toBeInTheDocument();
    expect(document.activeElement).toBe(button("Cancel"));
    await fireEvent.click(button("Cancel"));
    expect(entry.cancel).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Not known whether/)).toBeNull();
    fake.show({ ...entry, state: "sent", left: null });
    answer("already_sent");
    expect(await screen.findByText(/Too late to cancel: it was sent/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("reports how each one ended until it is closed", async () => {
    const ok = wakeEntry({ id: "a", state: "ended", left: null, outcome: { ok: true, sent: true, text: "Done." } });
    const bad = wakeEntry({ id: "b", own: false, subject: { kind: "decommission", node: "0000000000000012", what: "Remove " }, state: "ended", left: null, outcome: { ok: false, sent: null, text: "Not known." } });
    await show(ok, bad);
    const [, second] = screen.getAllByTestId("wake-entry");
    expect(second).toHaveTextContent("Remove, 0x0000000000000012");
    expect(second).toHaveTextContent("Not known.");
    await fireEvent.click(screen.getAllByRole("button", { name: "Close" })[1]);
    expect(bad.dismiss).toHaveBeenCalledTimes(1);
    expect(ok.dismiss).not.toHaveBeenCalled();
  });

  it("does not claim that nothing was sent where nobody can know", async () => {
    const ui = testUI({ t: createTranslator(() => "en") });
    const live = { state: "open" as LiveState["state"], asOf: null };
    ui.controller = new Proxy(ui.controller, { get: (c, k) => (k === "live" ? live : Reflect.get(c, k)) });
    const fake = fakeWake(ui);
    render(Harness, { ui, page: WakeNotice });
    const entry = wakeEntry({ cancel: vi.fn(async (): Promise<WakeCancel> => "unknown") });
    fake.show(entry);
    const card = await screen.findByTestId("wake-entry");
    expect(card).toHaveTextContent("Nothing has been sent yet");
    await fireEvent.click(button("Cancel"));
    await waitFor(() => expect(card).toHaveTextContent("Not known whether it was cancelled"));
    expect(card).toHaveTextContent("Waiting for the device");
    expect(card).not.toHaveTextContent("Nothing has been sent");
    fake.show();
    live.state = "lost";
    await waitFor(() => expect(screen.queryByTestId("wake-entry")).toBeNull());
    fake.show(entry);
    expect(await screen.findByTestId("wake-entry")).not.toHaveTextContent("Nothing has been sent");
  });

  it("hands the focus on when an entry goes: to the next one, else to where it was", async () => {
    const asked = document.body.appendChild(document.createElement("button"));
    asked.focus();
    const fake = await show();
    const ended = (id: string) => wakeEntry({ id, state: "ended", left: null, outcome: { ok: true, sent: true, text: "Done." } });
    const offer = wakeEntry({ id: "b", state: "offered", left: null });
    offer.dismiss = () => fake.show(ended("a"));
    fake.show(ended("a"), offer);
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByTestId("wake-entry")[1]));
    await fireEvent.click(button("Do not send"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("wake-entry")));
    fake.show();
    asked.focus();
    offer.dismiss = () => fake.show();
    fake.show(offer);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("wake-entry")));
    button("Do not send").focus();
    await fireEvent.click(button("Do not send"));
    await waitFor(() => expect(document.activeElement).toBe(asked));
    asked.focus();
    fake.show(offer);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("wake-entry")));
    asked.remove();
    button("Do not send").focus();
    await fireEvent.click(button("Do not send"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("wake-notice")));
  });

  describe("with many that ended", () => {
    const ended = (id: string, own = false) => wakeEntry({ id, own, subject: { kind: "invoke", node: "0000000000000011", nodeName: "Door", what: id }, state: "ended", left: null, outcome: { ok: true, sent: true, text: "Done." } });
    const names = () => screen.getAllByTestId("wake-entry").map((e) => e.textContent?.match(/\S+(?=, Door)/)?.[0]);
    beforeEach(() => sessionStorage.clear());

    it("shows the newest three, and the others on request; one that waits is never folded", async () => {
      await show(wakeEntry({ id: "w", subject: { kind: "invoke", node: "1", nodeName: "Door", what: "w" } }), ended("a"), ended("b"), ended("c"), ended("d"), ended("e"));
      expect(names()).toEqual(["w", "c", "d", "e"]);
      const more = button("Show 2 more that have ended");
      expect(more).toHaveAttribute("aria-expanded", "false");
      await fireEvent.click(more);
      expect(names()).toEqual(["w", "c", "d", "e", "a", "b"]);
      expect(more).toHaveAttribute("aria-expanded", "true");
    });

    it("folds by the end: what ended here last stays, also where it began first", async () => {
      const runs = (id: string) => wakeEntry({ id, subject: { kind: "invoke", node: "1", nodeName: "Door", what: id } });
      const fake = await show(runs("v"), runs("w"), ended("b"), ended("c"), ended("d"));
      fake.show(runs("v"), ended("w"), ended("b"), ended("c"), ended("d"));
      await waitFor(() => expect(names()).toEqual(["v", "w", "c", "d"]));
      const card = screen.getAllByTestId("wake-entry")[1];
      fake.show(ended("v"), ended("w"), ended("b"), ended("c"), ended("d"));
      await waitFor(() => expect(names()).toEqual(["v", "w", "d"]));
      expect(screen.getAllByTestId("wake-entry")[1]).toBe(card);
    });

    it("does not bring back after a reload what was closed, until the next sign-in", async () => {
      const mine = ended("a", true);
      const first = await show(mine, ended("b"));
      await fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
      expect(mine.dismiss).toHaveBeenCalledTimes(1);
      expect(Object.values({ ...sessionStorage }).join()).not.toMatch(/Door|0000000000000011/);
      first.view.unmount();
      await show(ended("a"), ended("b"));
      expect(names()).toEqual(["b"]);
      cleanup();
      // The list still has one of them: only what it lost is forgotten.
      await show(ended("a", true));
      expect(names()).toEqual(["a"]);
      cleanup();
      const { ui } = await show(ended("b"));
      ui.reset();
      cleanup();
      await show(ended("a"));
      expect(names()).toEqual(["a"]);
    });
  });

  it("stays in sight on a page that scrolls, below a dialog", async () => {
    await show(wakeEntry());
    const classes = screen.getByTestId("wake-notice").className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["sticky", "top-0", "overflow-y-auto"]));
    expect(Number(classes.find((c) => c.startsWith("z-"))?.slice(2))).toBeLessThan(50);
  });
});

describe("the words of a wait", () => {
  const kinds = ["invoke", "write", "acl", "bindings", "decommission", "interview", "window_open", "window_close", "fabric_remove", "icd_unregister"];
  it.each(["en", "de"])("read well without endpoint, cluster and member: %s", (locale) => {
    const t = createTranslator(() => locale);
    for (const k of kinds) expect(t(`wake.kind.${k}`, { endpoint: "", cluster: "", member: "" }).trim(), k).toMatch(/^\p{Lu}[\p{L} ]*\p{L}$/u);
  });
  it.each(["en", "de"])("tell the ends of a cancel apart: %s", (locale) => {
    const texts = ["nothing_sent", "already_sent", "unknown", "cancel_unknown"].map((k) => catalogs[locale][`wake.${k}`]);
    expect(texts.every(Boolean)).toBe(true);
    expect(new Set(texts).size).toBe(4);
  });
});
