// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The link page on the contract's fixtures, with the real words: every step,
// the operation with its events, every way it ends and the action that
// follows, a page left and opened again, a reload, and the try-out.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../../test/Harness.svelte";
import { body, createStreamClient, fixture, fixtureFetch, testUI, type TestUI } from "../../../../test/support";
import { ApiError, type ControllerNodeSummary, type LinkOutcome, type LinkPlan, type LinkProgress, type LinkResult } from "../../../api/client";
import { createTranslator } from "../../../i18n";
import type { LinkPreset } from "../../../context";
import { linkRunOf } from "./link-run.svelte";
import LinkWizard from "./LinkWizard.svelte";

const id = (n: string) => n.padStart(16, "0");
const SWITCH = { node_id_hex: id("21"), endpoint: 2 };
const LAMP = { node_id_hex: id("22"), endpoint: 1 };
const LINK: LinkPreset = { source: SWITCH, target: LAMP, clusters: ["0x0006", "0x0008"] };
// The node list's fixture has the other devices; the four of the links' sample are named here.
const NODES = (() => {
  const { nodes } = body<{ nodes: ControllerNodeSummary[] }>("controller-nodes.200");
  const named = Object.entries({ "21": "Wall Switch", "22": "Ceiling Light", "23": "Push Button", "24": "Fan" });
  return { nodes: [...nodes, ...named.map(([n, name]) => ({ ...nodes[0], node_id_hex: id(n), node_label: name, product_name: name }))] };
})();
const BASE = ["controller-links-endpoints.200", "controller-links-plan.200", "controller-links-create.200", "controller-links-check.200"];

type Answer = { status: number; body?: unknown };
/** A UI whose POST /controller/links and /remove stay open until the test answers. */
function openUI(locale: "de" | "en" = "en", preset: Record<string, Answer> = {}) {
  const ff = fixtureFetch(BASE);
  const pending: { path: string; body: Record<string, unknown>; answer: (a: Answer) => void; lose: () => void }[] = [];
  const fetchImpl = vi.fn((input: string, init?: RequestInit) => {
    const path = input.replace("/api/v1", "");
    const answers: Record<string, Answer> = { "GET /controller/nodes": { status: 200, body: NODES }, ...preset };
    const over = answers[`${init?.method ?? "GET"} ${path}`];
    if (over) {
      ff.sent.push({ method: init?.method ?? "GET", path: input, headers: {}, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return Promise.resolve(new Response(over.body === undefined ? null : JSON.stringify(over.body), { status: over.status }));
    }
    if (init?.method === "POST" && (path === "/controller/links" || path === "/controller/links/remove")) {
      return new Promise<Response>((resolve, reject) =>
        pending.push({
          path,
          body: JSON.parse(String(init.body)) as Record<string, unknown>,
          answer: (a) => resolve(new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status })),
          lose: () => reject(new TypeError("Failed to fetch")),
        }),
      );
    }
    return ff.fetch(input, init);
  });
  const ui = testUI({ client: createStreamClient("/api/v1", fetchImpl as never), t: createTranslator(() => locale) });
  const event = (p: Partial<LinkProgress>) =>
    ui.controller.applyEvent({ type: "link_progress", data: { operation: String(pending[pending.length - 1].body.operation), phase: "step", ...p } as LinkProgress });
  const over = (key: string, a: Answer) => (preset[key] = a);
  return { ui, pending, event, sent: ff.sent, over };
}
const show = (ui: TestUI, preset: LinkPreset = {}) => render(Harness, { ui, page: LinkWizard, pageProps: { preset } });
const next = () => fireEvent.click(screen.getByTestId("link-next"));

/** Opens a link's review and agrees to it. */
async function applied(locale: "de" | "en" = "en", answers?: Record<string, Answer>) {
  const x = openUI(locale, answers);
  const view = show(x.ui, LINK);
  await waitFor(() => expect(screen.getByTestId("link-apply")).toBeEnabled());
  await fireEvent.click(screen.getByTestId("link-apply"));
  await waitFor(() => expect(x.pending).toHaveLength(1));
  return { ...x, view };
}
const problem = (name: string) => ({ status: fixture(name).response.status, body: fixture(name).response.body });

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the source", () => {
  it.each([
    ["en", "Push Button", "only reports button presses"],
    ["de", "Push Button", "meldet nur Tastendrücke"],
  ] as const)("lists the parts that can control and greys out a button with its reason (%s)", async (locale, name, reason) => {
    const { ui } = openUI(locale);
    show(ui);
    const rows = await screen.findAllByTestId("link-source");
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(within(r).getByRole("radio")).toBeEnabled();
    const off = screen.getByTestId("link-source-unusable");
    expect(off).toHaveTextContent(name);
    expect(off).toHaveTextContent(reason);
    expect(within(off).getByRole("radio")).toBeDisabled();
    expect(screen.getByTestId("link-next")).toBeDisabled();
    // The others show on request.
    await fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getAllByTestId("link-source-unusable")).toHaveLength(5);
  });

  it("finds a device by its name, one that cannot control too, and says when none matches", async () => {
    const { ui } = openUI();
    show(ui);
    await screen.findAllByTestId("link-source");
    await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "wall" } });
    expect(screen.getAllByTestId("link-source")).toHaveLength(2);
    await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "fan" } });
    expect(screen.queryByTestId("link-source")).toBeNull();
    expect(screen.getByTestId("link-source-unusable")).toHaveTextContent("not read yet");
    await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("No match")).toBeInTheDocument();
  });

  it("explains itself where no device can control another", async () => {
    const list = body<{ endpoints: { source: boolean; source_reason?: string }[] }>("controller-links-endpoints.200");
    const { ui } = openUI("de", { "GET /controller/links/endpoints": { status: 200, body: { endpoints: list.endpoints.filter((e) => !e.source) } } });
    show(ui);
    expect(await screen.findByText("Kein Gerät hier kann andere direkt steuern.")).toBeInTheDocument();
    expect(screen.getByText(/Dafür braucht es einen Schalter/)).toBeInTheDocument();
    expect(screen.getAllByTestId("link-source-unusable").length).toBeGreaterThan(1);
  });

  it("is asked for a target chosen before, among those that fit it", async () => {
    const { ui } = openUI();
    show(ui, { target: { node_id_hex: LAMP.node_id_hex } });
    expect(await screen.findByTestId("link-chosen-target")).toHaveTextContent("Is controlled: Ceiling Light");
    expect(screen.getAllByTestId("link-source")).toHaveLength(2);
    await fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText("does not fit Ceiling Light")).toBeInTheDocument();
    await fireEvent.click(screen.getAllByRole("radio")[1]);
    await next();
    // The target stands with its functions.
    expect(screen.getByRole("checkbox", { name: "Ceiling Light" })).toBeChecked();
    expect(screen.getByRole("button", { name: "On/off" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows a refusal, an error and a retry instead of the list", async () => {
    const { ui, over } = openUI("en", { "GET /controller/links/endpoints": problem("controller-links.501") });
    show(ui);
    const again = await screen.findByRole("button", { name: "Reload" });
    over("GET /controller/links/endpoints", { status: 403, body: { code: "forbidden", title: "x", status: 403, type: "x" } });
    await fireEvent.click(again);
    expect(await screen.findByTestId("denied")).toBeInTheDocument();
  });
});

describe("the target", () => {
  it("offers what fits, best first, with the proposed functions on; one is needed", async () => {
    const { ui } = openUI("de");
    show(ui, { source: SWITCH });
    expect(await screen.findByTestId("link-chosen-source")).toHaveTextContent("Steuert: Wall Switch, Teil 2");
    const rows = screen.getAllByTestId("link-target");
    expect(rows[0]).toHaveTextContent("Ceiling Light");
    await fireEvent.click(within(rows[0]).getByRole("checkbox"));
    const chip = (name: string) => within(rows[0]).getByRole("button", { name });
    expect(chip("Ein/Aus")).toHaveAttribute("aria-pressed", "true");
    expect(chip("Helligkeit und Stufe")).toHaveAttribute("aria-pressed", "true");
    expect(chip("Gerät finden")).toHaveAttribute("aria-pressed", "false");
    await fireEvent.click(chip("Ein/Aus"));
    await fireEvent.click(chip("Helligkeit und Stufe"));
    expect(screen.getByRole("alert")).toHaveTextContent("Wähle mindestens eine Funktion.");
    expect(screen.getByTestId("link-next")).toBeDisabled();
  });

  it("keeps the choice through back, and plans several targets in one request", async () => {
    const { ui, sent } = openUI();
    show(ui, { source: SWITCH });
    await fireEvent.click(await screen.findByRole("checkbox", { name: "Ceiling Light" }));
    await fireEvent.click(screen.getByRole("checkbox", { name: "Kitchen" }));
    await fireEvent.click(screen.getByTestId("link-back"));
    expect(screen.getByRole("radio", { name: "Wall Switch, part 2" })).toBeChecked();
    await next();
    expect(screen.getByRole("checkbox", { name: "Kitchen" })).toBeChecked();
    await next();
    await screen.findByTestId("link-plan");
    const req = sent.find((s) => s.path.endsWith("/links/plan"))!.body;
    expect(req).toEqual({
      source: SWITCH,
      targets: [{ ...LAMP, clusters_hex: ["0x0006", "0x0008"] }, { node_id_hex: id("11"), endpoint: 1, clusters_hex: expect.arrayContaining(["0x0006"]) }],
    });
  });

  it("says that a preset's device is gone", async () => {
    const { ui } = openUI();
    show(ui, { source: { node_id_hex: id("99"), endpoint: 1 } });
    expect(await screen.findByTestId("link-preset-missing")).toHaveTextContent("This device is no longer there.");
  });
});

describe("the review", () => {
  it.each([
    ["en", "Ceiling Light", "Wall Switch, part 2 sends to Ceiling Light.", "Kitchen lets Wall Switch, part 2 control it.", "Functions: On/off, Brightness and level", "Wall Switch is asleep. Press a button on the device during set-up."],
    ["de", "Ceiling Light", "Wall Switch, Teil 2 sendet an Ceiling Light.", "Kitchen erlaubt Wall Switch, Teil 2, es zu steuern.", "Funktionen: Ein/Aus, Helligkeit und Stufe", "Wall Switch schläft gerade. Beim Einrichten einmal eine Taste am Gerät drücken."],
  ] as const)("says in sentences what is written and warns before it (%s)", async (locale, _n, sends, lets, functions, warning) => {
    const { ui, pending } = openUI(locale);
    show(ui, LINK);
    const plan = await screen.findByTestId("link-plan");
    for (const s of [sends, lets, functions]) expect(plan).toHaveTextContent(s);
    expect(plan.textContent).not.toMatch(/0x|ACL|Binding/);
    expect(screen.getByTestId("link-warnings")).toHaveTextContent(warning);
    // The entries with their ids stand under Details.
    expect(screen.getByTestId("link-plan-details")).toHaveTextContent(`OnOff (0x0006)`);
    expect(pending).toHaveLength(0);
  });

  it("warns of a device that is not reachable and of one that sleeps in between", async () => {
    const plan = body<LinkPlan>("controller-links-plan.200");
    plan.warnings = [{ code: "offline", node_id_hex: LAMP.node_id_hex }, { code: "sleepy", node_id_hex: SWITCH.node_id_hex }];
    const { ui } = openUI("en", { "POST /controller/links/plan": { status: 200, body: plan } });
    show(ui, LINK);
    const w = await screen.findByTestId("link-warnings");
    expect(w).toHaveTextContent("Ceiling Light is not reachable.");
    expect(w).toHaveTextContent("Wall Switch sleeps in between");
  });

  it.each([
    ["controller-links-plan.409-acl-full", "Kitchen has no room for another grant (2 needed, 1 allowed)."],
    ["controller-links-plan.409-limits-unknown", "Kitchen does not say how many grants it can hold."],
    ["controller-links-plan.409-not-bindable", "Push Button cannot be linked."],
    ["controller-links-plan.409-not-read", "Fan does not give all the information needed."],
    ["controller-links-plan.404", "A device is no longer there."],
  ])("names a refusal (%s), leaves the way back open and tries again", async (name, text) => {
    const { ui, over } = openUI("en", { "POST /controller/links/plan": problem(name) });
    show(ui, LINK);
    expect(await screen.findByTestId("link-refusal")).toHaveTextContent(text);
    expect(screen.getByTestId("link-apply")).toBeDisabled();
    expect(screen.getByTestId("link-back")).toBeEnabled();
    over("POST /controller/links/plan", problem("controller-links-plan.200"));
    await fireEvent.click(screen.getByRole("button", { name: "Review again" }));
    expect(await screen.findByTestId("link-plan")).toBeInTheDocument();
  });

  it("offers the try-out where everything stands already", async () => {
    const { ui } = openUI("de", { "POST /controller/links/plan": problem("controller-links-plan.200-empty") });
    show(ui, LINK);
    expect(await screen.findByTestId("link-plan-empty")).toHaveTextContent("Alles ist schon eingerichtet.");
    expect(screen.getByRole("heading", { name: "Verknüpfung prüfen" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Wall Switch, Teil 2 steuert Ceiling Light" })).toBeInTheDocument();
    expect(screen.queryByTestId("link-apply")).toBeNull();
    expect(screen.getByTestId("link-done")).toHaveAttribute("href", "#/controller/nodes?tab=links");
    expect(screen.getByTestId("link-try-start")).toBeInTheDocument();
  });
});

describe("the operation", () => {
  it.each([
    ["en", "Wall Switch is asleep. Press a button on the device to continue.", "1:05 left", "Set up. Wall Switch, part 2 now controls Ceiling Light."],
    ["de", "Wall Switch schläft. Drück einmal eine Taste am Gerät, dann geht es weiter.", "Noch 1:05", "Eingerichtet. Wall Switch, Teil 2 steuert jetzt Ceiling Light."],
  ] as const)("shows a row per step, the press that is waited for and the time left (%s)", async (locale, press, time, done) => {
    const { pending, event } = await applied(locale);
    expect(pending[0].body).toMatchObject({ source: SWITCH, plan: body<LinkPlan>("controller-links-plan.200").plan });
    expect(String(pending[0].body.operation)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    event({ phase: "started" });
    event({ step: "read", node_id_hex: LAMP.node_id_hex });
    // Another page's operation is not this one's.
    event({ operation: "another-operation", step: "withdraw", node_id_hex: LAMP.node_id_hex });
    event({ step: "await_wake", node_id_hex: SWITCH.node_id_hex, remaining_seconds: 65, deadline: "2026-01-01T00:02:00Z", check_in: "2026-01-01T01:00:00Z" });
    const steps = await screen.findByTestId("link-steps");
    await waitFor(() => expect(steps.querySelectorAll("li")).toHaveLength(2));
    expect(steps.querySelector('[data-step="read"]')).toHaveAttribute("data-state", "done");
    expect(steps).toHaveTextContent(press);
    expect(screen.getByTestId("link-time-left")).toHaveTextContent(time);
    // The device reports by itself only after the wait: that is no help and not said.
    expect(steps.textContent).not.toMatch(/by itself|von selbst/);
    // The step it announces is told at once: its request is the one that waits.
    event({ step: "write_binding", node_id_hex: SWITCH.node_id_hex });
    await Promise.resolve();
    expect(steps).toHaveTextContent(press);
    expect(screen.getByTestId("link-time-left")).toBeInTheDocument();
    expect(steps.querySelector('[data-step="write_binding"]')).toBeNull();
    // Written to and changed meanwhile: the device answered, it is awake.
    event({ step: "retry", node_id_hex: SWITCH.node_id_hex });
    await waitFor(() => expect(screen.queryByTestId("link-time-left")).toBeNull());
    expect(steps).not.toHaveTextContent(press);
    expect(steps.querySelector('[data-step="write_binding"]')).toHaveAttribute("data-state", "done");
    pending[0].answer(problem("controller-links-create.200"));
    expect(await screen.findByTestId("link-succeeded")).toHaveTextContent(done);
    expect(screen.queryByTestId("link-cancel")).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });

  it("gives no time for a device that wakes unannounced, and says when one reports by itself", async () => {
    const { event } = await applied();
    event({ step: "sleepy_node", node_id_hex: LAMP.node_id_hex, remaining_seconds: 30, deadline: "2026-01-01T00:00:30Z" });
    expect(await screen.findByTestId("link-steps")).toHaveTextContent("Ceiling Light may take a while to answer.");
    expect(screen.queryByTestId("link-time-left")).toBeNull();
    event({ step: "await_wake", node_id_hex: SWITCH.node_id_hex, remaining_seconds: 300, deadline: "2026-01-01T00:05:00Z", check_in: "2026-01-01T00:01:00Z" });
    await waitFor(() => expect(screen.getByTestId("link-steps")).toHaveTextContent(/reports by itself by .+ at the latest/));
  });

  it("says that another operation comes first, and names the step that failed past a wait of the way back", async () => {
    const { event } = await applied();
    event({ step: "queued", node_id_hex: SWITCH.node_id_hex, remaining_seconds: 240, deadline: "2026-01-01T00:04:00Z" });
    const steps = await screen.findByTestId("link-steps");
    expect(steps).toHaveTextContent(/Waiting for another operation on .+\./);
    expect(screen.queryByTestId("link-time-left")).toBeNull();
    event({ step: "write_binding", node_id_hex: SWITCH.node_id_hex });
    await waitFor(() => expect(screen.getByTestId("link-steps")).not.toHaveTextContent("Waiting for another operation"));
    event({ step: "queued", node_id_hex: LAMP.node_id_hex });
    event({ step: "withdraw", node_id_hex: LAMP.node_id_hex });
    await waitFor(() => expect(document.querySelector('[data-step="withdraw"]')).not.toBeNull());
    expect(document.querySelector('[data-step="write_binding"]')).toHaveAttribute("data-state", "failed");
    expect(document.querySelector('[data-step="queued"]')).toBeNull();
  });

  it("counts the time down on its own clock", async () => {
    vi.useFakeTimers({ now: Date.now(), shouldAdvanceTime: true });
    const { event } = await applied();
    event({ step: "await_wake", node_id_hex: SWITCH.node_id_hex, remaining_seconds: 50 });
    expect(await screen.findByTestId("link-time-left")).toHaveTextContent(/^(50|49) s left$/);
    await vi.advanceTimersByTimeAsync(20_000);
    await waitFor(() => expect(screen.getByTestId("link-time-left")).toHaveTextContent(/^(30|29|28) s left$/));
  });

  it("cancels once and says what stands", async () => {
    const { ui, pending, sent, over } = await applied();
    over(`DELETE /controller/links/operations/${String(pending[0].body.operation)}`, { status: 204 });
    await fireEvent.click(screen.getByTestId("link-cancel"));
    await waitFor(() => expect(screen.getByTestId("link-cancel")).toBeDisabled());
    expect(sent.filter((s) => s.method === "DELETE")).toHaveLength(1);
    pending[0].answer(problem("controller-links-create.409-cancelled"));
    const f = await screen.findByTestId("link-failed");
    expect(f).toHaveTextContent("Cancelled.");
    expect(f).toHaveTextContent("Not set up. Nothing was changed.");
    expect(ui.toastSpy.error).not.toHaveBeenCalled();
  });
});

describe("the end of an operation that failed", () => {
  const failed = async (outcome: Partial<LinkOutcome>, locale: "de" | "en" = "en", code = "link_failed") => {
    const x = await applied(locale);
    const p = body<Record<string, unknown>>("controller-links-create.502-stands");
    x.pending[0].answer({ status: 502, body: { ...p, code, link_outcome: { ...(p.link_outcome as LinkOutcome), ...outcome } } });
    return { ...x, text: await screen.findByTestId("link-failed") };
  };
  const grant = (state: LinkOutcome["grants"][number]["state"]) => ({ subject_hex: SWITCH.node_id_hex, target: LAMP, cluster_hex: "0x0006", state });

  it.each([
    ["en", "stands", "Incomplete. A grant still stands on Ceiling Light."],
    ["de", "stands", "Nicht vollständig. Auf Ceiling Light steht noch eine Freigabe."],
    ["en", "unconfirmed", "Incomplete. Whether a grant still stands on Ceiling Light could not be checked."],
    ["de", "unconfirmed", "Nicht vollständig. Ob auf Ceiling Light noch eine Freigabe steht, ließ sich nicht prüfen."],
    ["en", "needed", "A grant stays on Ceiling Light because another link needs it by now."],
    ["de", "needed", "Auf Ceiling Light bleibt eine Freigabe, weil inzwischen eine andere Verknüpfung sie braucht."],
  ] as const)("says a grant that %s: %s", async (locale, state, sentence) => {
    const { text } = await failed({ grants: [grant(state)], recovery: state === "needed" ? "retry" : "undo" }, locale);
    expect(text).toHaveTextContent(sentence);
    expect(screen.queryByTestId("link-undo") !== null).toBe(state !== "needed");
    expect(screen.getByTestId("link-retry")).toBeInTheDocument();
  });

  it("says nothing of a grant that is gone, and that nothing was changed", async () => {
    const { text } = await failed({ grants: [grant("gone")], changed: false, recovery: "retry" });
    expect(text).toHaveTextContent("Not set up. Nothing was changed.");
    expect(text.querySelectorAll("p")).toHaveLength(2);
    expect(screen.queryByTestId("link-undo")).toBeNull();
  });

  it.each(["written", "partial", "unknown"] as const)("names a source whose links may be incomplete (binding %s)", async (binding) => {
    const { text } = await failed({ binding, grants: [], recovery: "undo" });
    expect(text).toHaveTextContent("The links in Wall Switch, part 2 may be incomplete.");
  });

  it.each([
    ["controller-links-create.502-asleep", "did not wake up", "link-retry"],
    ["controller-links-create.409-binding-full", "Wall Switch has no room for another link.", undefined],
  ])("names the cause %s", async (name, text, button) => {
    const { pending } = await applied();
    pending[0].answer(problem(name));
    expect(await screen.findByTestId("link-failed")).toHaveTextContent(text);
    // The same request would be refused again: the way is back to the choice.
    if (button) expect(screen.getByTestId(button)).toBeInTheDocument();
    else expect(screen.getByRole("button", { name: "Review again" })).toBeInTheDocument();
  });

  it("claims nothing about the devices for an error that says nothing about them", async () => {
    const { pending } = await applied();
    pending[0].answer({ status: 500, body: { code: "internal", title: "Internal error", detail: "boom", status: 500, type: "x" } });
    const f = await screen.findByTestId("link-failed");
    expect(f).toHaveTextContent("That did not work: boom");
    expect(f).not.toHaveTextContent("Nothing was changed");
  });

  it("tries the same plan again without asking, with a new operation", async () => {
    const { pending } = await failed({ changed: false, recovery: "retry" });
    await fireEvent.click(screen.getByTestId("link-retry"));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[1].body.plan).toBe(pending[0].body.plan);
    expect(pending[1].body.operation).not.toBe(pending[0].body.operation);
  });

  it("shows a plan that is another one before it is written", async () => {
    const { pending, over } = await failed({ grants: [grant("stands")] });
    const plan = body<LinkPlan>("controller-links-plan.200");
    over("POST /controller/links/plan", { status: 200, body: { ...plan, plan: "another", changes: plan.changes.slice(1) } });
    await fireEvent.click(screen.getByTestId("link-retry"));
    expect(await screen.findByTestId("link-plan-changed")).toHaveTextContent("No longer needed: Kitchen lets Wall Switch, part 2 control it. (On/off)");
    expect(pending).toHaveLength(1);
  });

  it("takes back what it left, says so, and finishes a removal that did not go through", async () => {
    const { pending } = await failed({ grants: [grant("stands")], recovery: "undo" });
    await fireEvent.click(screen.getByTestId("link-undo"));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[1].path).toBe("/controller/links/remove");
    expect(pending[1].body).toMatchObject({ source: SWITCH, targets: [{ ...LAMP, clusters_hex: ["0x0006", "0x0008"] }, { node_id_hex: id("11"), endpoint: 1, clusters_hex: ["0x0006"] }] });
    expect(screen.getByRole("heading", { name: "Removing" })).toBeInTheDocument();
    pending[1].answer(problem("controller-links-remove.502-unconfirmed"));
    const f = await screen.findByTestId("link-failed");
    expect(f).toHaveTextContent("Not fully removed yet. Removing again finishes it.");
    await fireEvent.click(screen.getByRole("button", { name: "Remove again" }));
    await waitFor(() => expect(pending).toHaveLength(3));
    pending[2].answer(problem("controller-links-remove.200"));
    expect(await screen.findByTestId("link-succeeded")).toHaveTextContent("Undone.");
    expect(screen.queryByTestId("link-try")).toBeNull();
  });

  it("goes back to the review with what differs when the devices changed first", async () => {
    const { pending, over } = await applied("de");
    const plan = body<LinkPlan>("controller-links-plan.200");
    const more = { ...plan.changes[0], node_id_hex: LAMP.node_id_hex, target: LAMP };
    over("POST /controller/links/plan", { status: 200, body: { ...plan, plan: "another", changes: [...plan.changes, more] } });
    pending[0].answer(problem("controller-links-create.409-plan-changed"));
    const changed = await screen.findByTestId("link-plan-changed");
    expect(changed).toHaveTextContent("Die Geräte haben sich geändert. Bitte neu prüfen.");
    await waitFor(() => expect(changed).toHaveTextContent("Neu: Ceiling Light erlaubt Wall Switch, Teil 2, es zu steuern. (Ein/Aus)"));
    expect(pending).toHaveLength(1);
    await fireEvent.click(screen.getByTestId("link-apply"));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[1].body.plan).toBe("another");
  });
});

describe("leaving and coming back", () => {
  it("finds the running operation with its steps, and its end after the page was left", async () => {
    const { ui, pending, event, view } = await applied();
    event({ step: "read", node_id_hex: LAMP.node_id_hex });
    view.unmount();
    event({ step: "await_wake", node_id_hex: SWITCH.node_id_hex, remaining_seconds: 100 });
    const again = show(ui);
    await waitFor(() => expect(screen.getByTestId("link-steps").querySelectorAll("li")).toHaveLength(2));
    again.unmount();
    pending[0].answer(problem("controller-links-create.200"));
    await Promise.resolve();
    const third = show(ui);
    expect(await screen.findByTestId("link-succeeded")).toBeInTheDocument();
    // An end that was seen is not shown again.
    third.unmount();
    show(ui);
    expect(await screen.findAllByTestId("link-source")).toHaveLength(3);
  });

  it("goes on by the stream when the request is lost, and says that the set-up runs on", async () => {
    const { ui, pending, event } = await applied("de");
    ui.client.linkOperation = () => Promise.reject(new TypeError("Failed to fetch"));
    pending[0].lose();
    await waitFor(() => expect(screen.getByTestId("link-run-hint")).toHaveTextContent("Die Verbindung zum Server ist unterbrochen."));
    event({ phase: "succeeded", result: body<LinkResult>("controller-links-create.200") });
    expect(await screen.findByTestId("link-succeeded")).toBeInTheDocument();
  });

  it("takes a proxy's error page for a lost request, not for the operation's end", async () => {
    const { ui, pending } = await applied();
    const operation = String(pending[0].body.operation);
    const event = (seq: number, step: "await_wake" | "write_binding") => ({ operation, seq, phase: "step" as const, step, node_id_hex: SWITCH.node_id_hex, remaining_seconds: step === "await_wake" ? 65 : undefined });
    ui.client.linkOperation = vi.fn(async () => ({ wait: event(3, "await_wake"), progress: event(4, "write_binding") }));
    pending[0].answer({ status: 504 });
    await waitFor(() => expect(screen.getByTestId("link-steps")).toHaveTextContent("Press a button on the device"));
    expect(ui.client.linkOperation).toHaveBeenCalledWith(operation);
    expect(screen.getByTestId("link-time-left")).toHaveTextContent("1:05 left");
    expect(screen.queryByTestId("link-failed")).toBeNull();
  });

  it("asks for the end after a reload and shows it, without a guess from the plan", async () => {
    const f = body<{ progress: LinkProgress }>("controller-links-operation.200-failed");
    let own = "";
    const { sent } = await reloaded("en", {}, (operation) => {
      own = operation;
      return { status: 200, body: { progress: { ...f.progress, operation } } };
    });
    expect(await screen.findByTestId("link-failed")).toHaveTextContent("did not wake up");
    expect(own).not.toBe("");
    expect(sent.some((s) => s.path.endsWith("/links/plan"))).toBe(false);
    expect(sessionStorage).toHaveLength(0);
  });

  it("goes on with an operation the server still runs after a reload", async () => {
    const { ui, operation } = await reloaded("en", {}, (id) => ({
      status: 200,
      body: { progress: { operation: id, seq: 2, phase: "step", step: "write_acl", node_id_hex: LAMP.node_id_hex } },
    }));
    expect(await screen.findByTestId("link-steps")).toHaveTextContent("Grant on Ceiling Light");
    expect(screen.queryByTestId("link-unknown")).toBeNull();
    ui.controller.applyEvent({ type: "link_progress", data: { operation, seq: 3, phase: "succeeded", result: body<LinkResult>("controller-links-create.200") } });
    expect(await screen.findByTestId("link-succeeded")).toBeInTheDocument();
  });

  it("shows a cancel that did not get through and offers it again", async () => {
    const { ui } = await applied();
    ui.client.cancelLinkOperation = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    await fireEvent.click(screen.getByTestId("link-cancel"));
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalled());
    expect(screen.getByTestId("link-cancel")).toBeEnabled();
  });

  it("gives the focus to the heading when the button that had it is gone", async () => {
    const { pending } = await applied();
    screen.getByTestId("link-cancel").focus();
    pending[0].answer(problem("controller-links-create.200"));
    await screen.findByTestId("link-succeeded");
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Create link"));
  });

  /** What a reload leaves: the session storage, a new store and a new page. */
  async function reloaded(locale: "de" | "en", answers: Record<string, Answer>, known?: (operation: string) => Answer) {
    const first = await applied(locale);
    const kept = sessionStorage.getItem(sessionStorage.key(0)!)!;
    expect(kept).toContain(String(first.pending[0].body.operation));
    cleanup();
    const operation = String(first.pending[0].body.operation);
    const x = openUI(locale, known ? { ...answers, [`GET /controller/links/operations/${operation}`]: known(operation) } : answers);
    show(x.ui);
    return { ...x, operation: String(first.pending[0].body.operation) };
  }

  it.each([
    ["en", "Whether the set-up finished is not known here."],
    ["de", "Ob das Einrichten fertig wurde, ist hier nicht bekannt."],
  ] as const)("says after a reload that the end is not known, and follows the stream again (%s)", async (locale, text) => {
    const { ui, operation } = await reloaded(locale, {});
    expect(await screen.findByTestId("link-unknown")).toHaveTextContent(text);
    ui.controller.applyEvent({ type: "link_progress", data: { operation, seq: 4, phase: "step", step: "write_acl", node_id_hex: LAMP.node_id_hex } });
    await waitFor(() => expect(screen.queryByTestId("link-unknown")).toBeNull());
    expect(screen.getByTestId("link-steps")).toHaveTextContent("Ceiling Light");
  });

  it("asks the devices after a reload: nothing left to write means it is set up", async () => {
    await reloaded("en", { "POST /controller/links/plan": problem("controller-links-plan.200-empty") });
    expect(await screen.findByTestId("link-succeeded")).toHaveTextContent("Set up.");
  });

  it("goes to the review when a cancel finds no operation any more", async () => {
    const { ui, event } = await applied();
    event({ step: "read", node_id_hex: LAMP.node_id_hex });
    ui.client.cancelLinkOperation = () => Promise.reject(new ApiError(404, "x", problem("controller-links-cancel.404").body as never));
    await fireEvent.click(screen.getByTestId("link-cancel"));
    // The server does not know the operation either: how it ended is not known.
    await screen.findByTestId("link-unknown");
    await fireEvent.click(screen.getByRole("button", { name: "Review again" }));
    expect(await screen.findByTestId("link-plan")).toBeInTheDocument();
    expect(sessionStorage).toHaveLength(0);
  });

  it("forgets an operation of long ago", async () => {
    await applied();
    const key = sessionStorage.key(0)!;
    const r = JSON.parse(sessionStorage.getItem(key)!) as { started: number };
    cleanup();
    sessionStorage.setItem(key, JSON.stringify({ ...r, started: Date.now() - 2 * 3_600_000 }));
    const { ui } = openUI();
    show(ui);
    expect(await screen.findAllByTestId("link-source")).toHaveLength(3);
    expect(sessionStorage).toHaveLength(0);
  });
});

describe("the try-out", () => {
  async function done(locale: "de" | "en", check: Answer) {
    const x = await applied(locale, { "POST /controller/links/check": check });
    x.pending[0].answer(problem("controller-links-create.200"));
    // It is offered, not begun, and the page can be closed.
    const start = await screen.findByTestId("link-try-start");
    expect(screen.getByTestId("link-done")).toHaveAttribute("href", "#/controller/nodes?tab=links");
    expect(x.sent.some((s) => s.path.endsWith("/links/check"))).toBe(false);
    // Through the store, which counts it among the long requests.
    const counted = vi.spyOn(x.ui.controller, "checkLinks");
    await fireEvent.click(start);
    expect(counted).toHaveBeenCalledTimes(1);
    return x;
  }

  it.each([
    ["en", "Ceiling Light: Reaction seen"],
    ["de", "Ceiling Light: Reaktion gesehen"],
  ] as const)("names the device that reacted (%s)", async (locale, text) => {
    await done(locale, problem("controller-links-check.200"));
    expect(await screen.findByTestId("link-reacted")).toHaveTextContent(text);
  });

  it.each([
    ["en", ["No reaction seen yet", "The device may have been in that state already.", "The switch may not have woken up."]],
    ["de", ["Noch keine Reaktion gesehen", "Vielleicht war das Gerät schon in diesem Zustand.", "Vielleicht ist der Schalter nicht aufgewacht."]],
  ] as const)("names the two likely causes when nothing was seen (%s)", async (locale, texts) => {
    const { sent } = await done(locale, problem("controller-links-check.200-silent"));
    await waitFor(() => expect(screen.getByTestId("link-try")).toHaveTextContent(texts[0]));
    for (const x of texts) expect(screen.getByTestId("link-try")).toHaveTextContent(x);
    // The lists themselves are a link away.
    const hrefs = [...screen.getByTestId("link-try").querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([`#/controller/node/${SWITCH.node_id_hex}?tab=bindings`, `#/controller/node/${LAMP.node_id_hex}?tab=acl`]);
    await fireEvent.click(screen.getByTestId("link-try-start"));
    await waitFor(() => expect(sent.filter((s) => s.path.endsWith("/links/check"))).toHaveLength(2));
  });

  it("says when the device reports nothing", async () => {
    await done("en", problem("controller-links-check.200-not-observable"));
    await waitFor(() => expect(screen.getByTestId("link-not-observable")).toHaveTextContent("Ceiling Light: This device does not report its changes right now."));
  });

  it("names a device that reports nothing beside one that does", async () => {
    const plug = { node_id_hex: id("11"), endpoint: 1 };
    const x = openUI("en", { "POST /controller/links/check": { status: 200, body: { state: "silent", not_observable: [plug] } } });
    show(x.ui, { source: SWITCH, target: LAMP, clusters: ["0x0006"] });
    await waitFor(() => expect(screen.getByTestId("link-apply")).toBeEnabled());
    void linkRunOf(x.ui.client, x.ui.controller).create(SWITCH, [{ ...LAMP, clusters_hex: ["0x0006"] }, { ...plug, clusters_hex: ["0x0006"] }], body<LinkPlan>("controller-links-plan.200"));
    await waitFor(() => expect(x.pending).toHaveLength(1));
    x.pending[0].answer(problem("controller-links-create.200"));
    await fireEvent.click(await screen.findByTestId("link-try-start"));
    await waitFor(() => expect(screen.getByTestId("link-try")).toHaveTextContent("No reaction seen yet"));
    expect(screen.getAllByTestId("link-not-observable")).toHaveLength(1);
    expect(screen.getByTestId("link-not-observable")).toHaveTextContent("Kitchen: This device does not report");
  });

  it("shows an error of the check and offers it again", async () => {
    await done("en", { status: 404, body: { code: "not_found", title: "x", detail: "no such node", status: 404, type: "x" } });
    await waitFor(() => expect(screen.getByTestId("link-try")).toHaveTextContent("That did not work: no such node"));
    expect(screen.getByTestId("link-try-start")).toBeInTheDocument();
  });
});
