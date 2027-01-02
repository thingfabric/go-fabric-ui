// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, fixture, testUI, type TestUI } from "../../../test/support";
import { createTranslator } from "../../i18n";
import { ApiError, type LinkList, type LinkOperation, type LinkOutcome, type LinkProgress, type LinkResult } from "../../api/client";
import Links from "./Links.svelte";
import { linkRunOf } from "./links/link-run.svelte";
import Nodes from "./Nodes.svelte";

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

const SWITCH = "0000000000000021";
const LIGHT = "0000000000000022";
const REMOVE = "POST /controller/links/remove";
const FIXTURES = ["controller-links.200", "controller-links-endpoints.200", "controller-nodes.200"];

function open(opts: Parameters<typeof testUI>[0] = {}): TestUI {
  const ui = testUI({ fixtures: FIXTURES, t: createTranslator(() => "en"), ...opts });
  render(Harness, { ui, page: Links });
  return ui;
}

const cards = () => screen.findAllByTestId("link");
const cardWith = async (text: string) => (await cards()).find((c) => c.textContent?.includes(text))!;
const removals = (ui: TestUI) => ui.sent.filter((s) => s.method === "POST" && s.path.endsWith("/links/remove")).map((s) => s.body as Record<string, unknown>);

/** Opens the tab with a removal that stays open: its operation, its events, and the end of its request. */
async function removing(opts: { operation?: () => Promise<LinkOperation>; cancel?: () => Promise<void> } = {}) {
  const ui = open({ answers: { "GET /controller/links/operations": { status: 200, body: { operations: [] } } } });
  let seq = 0;
  let settle: { resolve: (r: LinkResult) => void; reject: (e: unknown) => void } = { resolve: () => {}, reject: () => {} };
  ui.client.removeLinks = vi.fn(() => new Promise<LinkResult>((resolve, reject) => (settle = { resolve, reject })));
  ui.client.linkOperation = vi.fn(opts.operation ?? (async () => Promise.reject(new TypeError("Failed to fetch"))));
  ui.client.cancelLinkOperation = vi.fn(opts.cancel ?? (async () => {}));
  await fireEvent.click(within(await cardWith("Set up")).getByRole("button", { name: /^Remove: / }));
  await waitFor(() => expect(ui.client.removeLinks).toHaveBeenCalled());
  const calls = () => vi.mocked(ui.client.removeLinks).mock.calls;
  const event = (p: Partial<LinkProgress>) =>
    ui.controller.applyEvent({ type: "link_progress", data: { operation: calls()[calls().length - 1][0].operation, seq: ++seq, phase: "step", node_id_hex: SWITCH, ...p } });
  return { ui, event, calls, answer: (res: LinkResult) => settle.resolve(res), fail: (e: unknown) => settle.reject(e) };
}
const GONE: LinkResult = { changes: [], retries: 0, unknown_nodes: [] };
const lostRequest = new TypeError("Failed to fetch");
const proxyPage = new ApiError(504, "POST /controller/links/remove: 504");
const running = (o: Partial<LinkOperation> = {}): LinkOperation => ({ progress: { operation: "", seq: 1, phase: "started" }, ...o });

/** The list with one link per state. */
function everyState(): LinkList {
  const l = body<LinkList>("controller-links.200");
  expect(new Set(l.links.map((x) => x.state))).toEqual(new Set(["ok", "grant_missing", "target_unknown", "not_read"]));
  return l;
}

describe("Controller Links", () => {
  it("shows every state in words with its action, and technical names under Details only", async () => {
    everyState();
    open();
    const missing = await cardWith("Grant missing");
    expect(within(missing).getByRole("link", { name: /^Repair: / })).toHaveAttribute(
      "href",
      "#/controller/links/new?source=0000000000000011&source_ep=1&target=0000000000000012&target_ep=1&clusters=0x0006",
    );
    expect(within(missing).getByText("On/off")).toBeInTheDocument();
    const notRead = await cardWith("Not checked");
    expect(within(notRead).getByRole("link", { name: /^Check: / })).toBeInTheDocument();
    const unknown = await cardWith("Target unknown");
    expect(unknown).toHaveTextContent("Unknown device (…0099)");
    expect(unknown).toHaveTextContent("another controller of the same network manages it");
    expect(within(unknown).queryByRole("link")).toBeNull();
    for (const c of await cards()) {
      expect(within(c).getByRole("button", { name: /^Remove: .+ controls .+/ })).toBeInTheDocument();
      const shown = c.cloneNode(true) as HTMLElement;
      shown.querySelector("details")!.remove();
      expect(shown.textContent).not.toMatch(/ACL|Binding|cluster|OnOff|0x/i);
      expect(c.querySelector("details")).toHaveTextContent(/OnOff 0x0006/);
    }
  });

  it("lists grants without a link under Clean up, what is not known, and entries it leaves alone", async () => {
    const ui = open({ fixtures: [...FIXTURES, "controller-node-interview.204"] });
    const grants = await screen.findAllByTestId("link-grant");
    expect(grants).toHaveLength(3);
    const text = grants.map((g) => g.textContent).join("|");
    for (const s of ["Orphaned grant", "Device unknown", "another controller may still need it", "The device is asked before it is removed."]) expect(text).toContain(s);
    expect(screen.getByTestId("links-other")).toHaveTextContent("1 further entry");
    const unread = screen.getByTestId("links-unread");
    expect(within(unread).getAllByRole("button")).toHaveLength(1);
    ui.answer("POST /controller/nodes/0000000000000024/interview", { status: 204 });
    await fireEvent.click(within(unread).getByRole("button"));
    await waitFor(() => expect(ui.sent.filter((s) => s.path.endsWith("/controller/links"))).toHaveLength(2));
  });

  it("offers the first link when there is none", async () => {
    open({ answers: { "GET /controller/links": { status: 200, body: { links: [], grants: [], unread: [], other_bindings: [] } } } });
    expect(await screen.findByText("No links yet")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Create link" })).toHaveLength(1);
    expect(screen.queryByTestId("links")).toBeNull();
  });

  it("removes a link after the question, and names an unknown target before and after", async () => {
    const ui = open();
    ui.answer(REMOVE, { status: 200, body: { changes: [], retries: 0, unknown_nodes: ["0000000000000099"] } });
    await fireEvent.click(within(await cardWith("Target unknown")).getByRole("button", { name: /^Remove: / }));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    const asked = (ui.confirmSpy.mock.calls[0] as unknown as [{ body: string; destructive: boolean }])[0];
    expect(asked.body).toContain("it may belong to another controller");
    expect(asked.destructive).toBe(true);
    expect(ui.toastSpy.success.mock.calls[0][0]).toMatch(/^The link is removed\. This controller does not know a target device/);
    const { operation, ...req } = removals(ui)[0];
    expect(operation).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(req).toEqual({ wait_seconds: 300, source: { node_id_hex: SWITCH, endpoint: 1 }, targets: [{ node_id_hex: "0000000000000099", endpoint: 1, clusters_hex: ["0x0006"] }] });
  });

  it("asks nothing of the server when the question is declined", async () => {
    const ui = open({ confirm: false });
    await fireEvent.click(within((await cards())[0]).getByRole("button", { name: /^Remove: / }));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
    expect(removals(ui)).toHaveLength(0);
  });

  it("removes picked entries, one request per source and one for the grants", async () => {
    const ui = open();
    ui.answer(REMOVE, { status: 200, body: { changes: [], retries: 0, unknown_nodes: [] } });
    await cards();
    const boxes = screen.getAllByRole("checkbox");
    for (const b of boxes) await fireEvent.click(b);
    await fireEvent.click(screen.getByRole("button", { name: `Remove selected (${boxes.length})` }));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith(`${boxes.length} entries are removed.`));
    const sent = removals(ui);
    // The kitchen light, and both parts of the switch; then the grants.
    expect(sent.map((r) => (r.grants ? "grants" : JSON.stringify(r.source)))).toEqual([
      '{"node_id_hex":"0000000000000011","endpoint":1}',
      `{"node_id_hex":"${SWITCH}","endpoint":1}`,
      `{"node_id_hex":"${SWITCH}","endpoint":2}`,
      "grants",
    ]);
    expect(sent[1].targets).toHaveLength(2);
    expect(sent[3].grants).toContainEqual({ subject_hex: "0000000000000098", node_id_hex: LIGHT, endpoint: 1, all_clusters: true });
    expect((ui.confirmSpy.mock.calls[0] as unknown as [{ body: string }])[0].body).toContain("devices this controller does not know");
    expect(new Set(sent.map((r) => r.operation)).size).toBe(4);
  });

  it("shows the wait for a sleeping switch through the step it announces, and cancels", async () => {
    const { ui, event, fail, calls } = await removing();
    event({ operation: "someone-else", step: "await_wake", remaining_seconds: 9 });
    expect(screen.getByRole("status")).toHaveTextContent("Starting…");
    event({ step: "queued", remaining_seconds: 200 });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Waiting for another operation on"));
    expect(screen.queryByTestId("link-remaining")).toBeNull();
    const press = "Press a button on the device to continue.";
    const waits = async () => {
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(press));
      expect(screen.getByRole("status")).toHaveTextContent("reports by itself by");
      expect(screen.getByTestId("link-remaining")).toHaveTextContent("2:00 left");
    };
    event({ step: "await_wake", remaining_seconds: 120, check_in: "2026-12-24T10:00:00Z" });
    await waits();
    // The step it announces is told at once, and its request is the one that waits.
    event({ step: "write_binding" });
    await waits();
    expect(screen.getByRole("status")).not.toContainElement(screen.getByTestId("link-remaining"));
    for (const b of screen.getAllByRole("button", { name: /^Remove: / })) expect(b).toBeDisabled();
    // A step beyond it, on the same device: the switch is awake.
    event({ step: "read" });
    await waitFor(() => expect(screen.getByRole("status")).not.toHaveTextContent(press));
    expect(screen.queryByTestId("link-remaining")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(ui.client.cancelLinkOperation).toHaveBeenCalledWith(calls()[0][0].operation);
    fail(new ApiError(409, "Cancelled", fixture("controller-links-create.409-cancelled").response.body as never));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Not removed. Nothing was changed.");
    expect(alert).toHaveTextContent("Cancelled.");
  });

  it.each([
    ["a proxy's error page", proxyPage],
    ["a connection that broke", lostRequest],
  ])("takes %s for no end: asks where the removal stands and goes on", async (_, err) => {
    const wait = { operation: "", seq: 2, phase: "step", step: "await_wake", node_id_hex: SWITCH, remaining_seconds: 90 } as LinkProgress;
    let op = running();
    const x = await removing({ operation: async () => op });
    const own = x.calls()[0][0].operation;
    op = { wait: { ...wait, operation: own }, progress: { operation: own, seq: 3, phase: "step", step: "write_binding", node_id_hex: SWITCH } };
    x.fail(err);
    // What the stream did not tell is there: the wait.
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Press a button on the device"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
    // An event the answer was already ahead of changes nothing.
    x.event({ seq: 1, step: "read" });
    expect(screen.getByRole("status")).toHaveTextContent("Press a button on the device");
    x.event({ seq: 4, phase: "succeeded", result: GONE });
    await waitFor(() => expect(x.ui.toastSpy.success).toHaveBeenCalledWith("The link is removed."));
  });

  it("says that the operation goes on while the server cannot be reached, and asks again when the stream is back", async () => {
    let op: (() => Promise<LinkOperation>) | null = null;
    const x = await removing({ operation: () => (op ? op() : Promise.reject(lostRequest)) });
    x.fail(lostRequest);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("The operation goes on there."));
    const own = x.calls()[0][0].operation;
    op = async () => ({ progress: { operation: own, seq: 9, phase: "succeeded", result: GONE } });
    x.ui.controller.resync();
    await waitFor(() => expect(x.ui.toastSpy.success).toHaveBeenCalledWith("The link is removed."));
  });

  it("learns an end the stream missed while its request hangs", async () => {
    let own = "";
    const x = await removing({ operation: async () => ({ progress: { operation: own, seq: 5, phase: "failed", code: "link_node_asleep", node_id_hex: SWITCH } }) });
    own = x.calls()[0][0].operation;
    x.ui.controller.resync();
    expect(await screen.findByRole("alert")).toHaveTextContent("did not wake up");
  });

  it("says that the end is not known only when the server does not know it", async () => {
    const x = await removing({ operation: () => Promise.reject(new ApiError(404, "No such operation", fixture("controller-links-operation.404").response.body as never)) });
    x.fail(proxyPage);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Whether everything was removed is not known here.");
    expect(alert).not.toHaveTextContent(/Nothing was changed/);
    await fireEvent.click(screen.getByRole("button", { name: "Remove again" }));
    expect(x.calls()).toHaveLength(2);
    expect(x.calls()[1][0].operation).not.toBe(x.calls()[0][0].operation);
  });

  it("claims nothing about the devices for an error that says nothing about them", async () => {
    const x = await removing();
    x.fail(new ApiError(500, "boom", { type: "x", title: "Internal error", status: 500, code: "internal", detail: "boom" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("That did not work: boom");
    expect(alert).not.toHaveTextContent(/Nothing was changed|Not fully removed/);
  });

  it("shows a cancel that did not get through and offers it again; one that finds no operation asks how it ended", async () => {
    let refuse: unknown = lostRequest;
    let own = "";
    const x = await removing({ cancel: () => Promise.reject(refuse), operation: async () => ({ progress: { operation: own, seq: 7, phase: "succeeded", result: GONE } }) });
    own = x.calls()[0][0].operation;
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(x.ui.toastSpy.error).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    refuse = new ApiError(404, "No such operation", fixture("controller-links-cancel.404").response.body as never);
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(x.ui.toastSpy.success).toHaveBeenCalledWith("The link is removed."));
  });

  it("sends the remaining requests with the tab closed, and shows a failure on return", async () => {
    const ui = open();
    const settle: { resolve: (r: LinkResult) => void; reject: (e: unknown) => void }[] = [];
    ui.client.removeLinks = vi.fn(() => new Promise<LinkResult>((resolve, reject) => settle.push({ resolve, reject })));
    await cards();
    for (const b of screen.getAllByRole("checkbox")) await fireEvent.click(b);
    await fireEvent.click(screen.getByRole("button", { name: /^Remove selected/ }));
    await waitFor(() => expect(settle).toHaveLength(1));
    cleanup();
    settle[0].resolve(GONE);
    await waitFor(() => expect(settle).toHaveLength(2));
    settle[1].reject(new ApiError(502, "x", fixture("controller-links-remove.502-unconfirmed").response.body as never));
    await Promise.resolve();
    render(Harness, { ui, page: Links });
    expect(await screen.findByRole("alert")).toHaveTextContent("Not fully removed yet.");
    // The request that failed and those after it.
    await fireEvent.click(screen.getByRole("button", { name: "Remove again" }));
    await waitFor(() => expect(settle).toHaveLength(3));
    settle[2].resolve(GONE);
    await waitFor(() => expect(settle).toHaveLength(4));
    settle[3].resolve(GONE);
    await waitFor(() => expect(settle).toHaveLength(5));
    settle[4].resolve(GONE);
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
  });

  const notKnown = () => Promise.reject(new ApiError(404, "No such operation", fixture("controller-links-operation.404").response.body as never));

  it("takes the server's not knowing for the end once the operation was seen, though the request never answers", async () => {
    const x = await removing({ operation: notKnown });
    // Not seen yet, the request may still be on its way.
    x.ui.controller.resync();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("status")).toBeInTheDocument();
    x.event({ step: "read" });
    x.ui.controller.resync();
    expect(await screen.findByRole("alert")).toHaveTextContent("Whether everything was removed is not known here.");
  });

  it("does so too when an operation cannot run any more, seen or not", async () => {
    const x = await removing({ operation: notKnown });
    const at = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(at + 460_000);
    x.ui.controller.resync();
    expect(await screen.findByRole("alert")).toHaveTextContent("is not known here");
    clock.mockRestore();
  });

  it("keeps the wish to cancel until the server knows the operation", async () => {
    let known = false;
    const x = await removing({
      operation: notKnown,
      cancel: () => (known ? Promise.resolve() : Promise.reject(new ApiError(404, "x", fixture("controller-links-cancel.404").response.body as never))),
    });
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("status")).toHaveTextContent("Cancelling…");
    known = true;
    x.event({ phase: "started" });
    await waitFor(() => expect(x.ui.client.cancelLinkOperation).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("status")).toHaveTextContent("Cancelling…");
    x.fail(new ApiError(409, "Cancelled", fixture("controller-links-create.409-cancelled").response.body as never));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cancelled.");
  });

  it("reads the list again when a removal answered, without a word of the stream", async () => {
    const x = await removing();
    const loads = () => x.ui.sent.filter((s) => s.path.endsWith("/controller/links")).length;
    const before = loads();
    x.answer(GONE);
    await waitFor(() => expect(loads()).toBeGreaterThan(before));
  });

  /** A page loaded anew: another store on the same session storage. */
  async function reloaded(end: (operation: string) => LinkOperation) {
    const ui = open();
    ui.client.removeLinks = vi.fn(() => new Promise<LinkResult>(() => {}));
    await cards();
    for (const b of screen.getAllByRole("checkbox")) await fireEvent.click(b);
    await fireEvent.click(screen.getByRole("button", { name: /^Remove selected/ }));
    await waitFor(() => expect(ui.client.removeLinks).toHaveBeenCalled());
    const operation = vi.mocked(ui.client.removeLinks).mock.calls[0][0].operation;
    cleanup();
    const next = testUI({ fixtures: FIXTURES, t: createTranslator(() => "en") });
    next.client.linkOperation = vi.fn(async () => end(operation));
    next.client.removeLinks = vi.fn(async () => GONE);
    render(Harness, { ui: next, page: Links });
    return { next, operation, first: vi.mocked(ui.client.removeLinks).mock.calls[0][0] };
  }

  it("asks for the running removal after a reload, and offers the rest without sending it", async () => {
    const { next, operation, first } = await reloaded((operation) => ({ progress: { operation, seq: 5, phase: "succeeded", result: GONE } }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not fully removed yet. Removing again finishes it.");
    expect(next.client.linkOperation).toHaveBeenCalledWith(operation);
    expect(next.client.removeLinks).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "Remove again" }));
    await waitFor(() => expect(next.client.removeLinks).toHaveBeenCalledTimes(3));
    // The one that went through is not sent again.
    expect(vi.mocked(next.client.removeLinks).mock.calls.map((c) => JSON.stringify(c[0].source))).not.toContain(JSON.stringify(first.source));
    await waitFor(() => expect(sessionStorage).toHaveLength(0));
  });

  it("follows a removal that still runs after a reload", async () => {
    await reloaded((operation) => ({ progress: { operation, seq: 2, phase: "step", step: "read", node_id_hex: SWITCH } }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Checking"));
    expect(sessionStorage).toHaveLength(1);
  });

  it("takes the focus to the bar when it changes and to the list when it goes", async () => {
    const x = await removing();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    cancel.focus();
    x.fail(new ApiError(409, "Cancelled", fixture("controller-links-create.409-cancelled").response.body as never));
    await screen.findByRole("alert");
    await waitFor(() => expect(screen.getByTestId("link-bar")).toContainElement(document.activeElement as HTMLElement));
    const close = screen.getByRole("button", { name: "Close" });
    close.focus();
    await fireEvent.click(close);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("group", { name: "Links" })));
  });

  it("says what an unfinished removal left and finishes it with the same request", async () => {
    const ui = open();
    const f = fixture("controller-links-remove.502-unconfirmed");
    expect((f.response.body as { link_outcome: LinkOutcome }).link_outcome.changed).toBe(true);
    ui.answer(REMOVE, f.response);
    await fireEvent.click(within(await cardWith("Set up")).getByRole("button", { name: /^Remove: / }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Not fully removed yet. Removing again finishes it.");
    ui.answer(REMOVE, { status: 200, body: { changes: [], retries: 0, unknown_nodes: [] } });
    await fireEvent.click(screen.getByRole("button", { name: "Remove again" }));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("The link is removed."));
    const [a, b] = removals(ui);
    expect({ ...a, operation: "" }).toEqual({ ...b, operation: "" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not say that nothing changed when one of several requests went through", async () => {
    const ui = open();
    const answers = [Promise.resolve({ changes: [], retries: 0, unknown_nodes: [] }), Promise.reject(new ApiError(409, "Cancelled", fixture("controller-links-create.409-cancelled").response.body as never))];
    answers[1].catch(() => {});
    ui.client.removeLinks = vi.fn(() => answers.shift()!) as never;
    await fireEvent.click(within(await cardWith("Grant missing")).getByRole("checkbox"));
    await fireEvent.click(within(await cardWith("Set up")).getByRole("checkbox"));
    await fireEvent.click(screen.getByRole("button", { name: "Remove selected (2)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not fully removed yet.");
  });

  it("does not offer to repeat the removal of a grant a link needs", async () => {
    const ui = open();
    ui.answer(REMOVE, fixture("controller-links-remove.409-grant-needed").response);
    await fireEvent.click(within((await screen.findAllByTestId("link-grant"))[0]).getByRole("button", { name: /^Remove: / }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Remove the link instead.");
    expect(screen.queryByRole("button", { name: "Remove again" })).toBeNull();
  });

  it("reloads when an operation elsewhere ended", async () => {
    const ui = open();
    await cards();
    const loads = () => ui.sent.filter((s) => s.path.endsWith("/controller/links")).length;
    const before = loads();
    ui.controller.applyEvent({ type: "link_progress", data: { operation: "elsewhere", seq: 1, phase: "succeeded" } });
    await waitFor(() => expect(loads()).toBe(before + 1));
  });
});

describe("Controller Nodes — links", () => {
  it("shows the tab while the server serves links, and which node can control others", async () => {
    const ui = testUI({ fixtures: [...FIXTURES, "controller-status.200"] });
    render(Harness, { ui, page: Nodes, pageProps: { tab: "links" } });
    // Until the status says so, the list.
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    expect(screen.queryByText("controller.nodes.tab.links")).toBeNull();
    expect(screen.getByText("controller.links.badge.capable")).toHaveAttribute("title", "controller.links.badge.capable_hint");
    await ui.controller.loadStatus();
    expect(await screen.findByTestId("links")).toBeInTheDocument();
    expect(screen.getByText("controller.nodes.tab.links").closest("a")).toHaveAttribute("href", "#/controller/nodes?tab=links");
  });
});

describe("what runs beside the tab", () => {
  const LINKS = "GET /controller/links/operations";

  it("is not asked for again at a server that has no such list, until its next status", async () => {
    const ui = testUI({ fixtures: FIXTURES, t: createTranslator(() => "en") });
    const list = vi.fn(async () => Promise.reject(new ApiError(404, "GET /controller/links/operations: 404")));
    ui.client.linkOperations = list as never;
    render(Harness, { ui, page: Links });
    await cards();
    const step = async (seq: number) => {
      ui.controller.applyEvent({ type: "link_progress", data: { operation: "elsewhere", seq, phase: "step" } });
      await new Promise((r) => setTimeout(r, 1050));
    };
    await step(1);
    await step(2);
    expect(list).toHaveBeenCalledTimes(1);
    ui.answer("GET /controller/status", { status: 200, body: body("controller-status.200") });
    await ui.controller.loadStatus();
    await step(3);
    expect(list).toHaveBeenCalledTimes(2);
  });
  const setUp = (o: object = {}) => ({
    operation: "elsewhere",
    kind: "create",
    started_at: "2030-01-01T00:00:00Z",
    source: { node_id_hex: SWITCH, endpoint: 1 },
    targets: [{ node_id_hex: LIGHT, endpoint: 1, clusters_hex: ["0x0008"] }],
    progress: { operation: "elsewhere", seq: 3, phase: "step", step: "await_wake", node_id_hex: SWITCH },
    ...o,
  });

  it("lists a set-up begun elsewhere, and its grant is no leftover until it ended", async () => {
    const ui = open({ answers: { [LINKS]: { status: 200, body: { operations: [setUp()] } } } });
    expect(await screen.findByTestId("links-running")).toHaveTextContent(/Set-up: .+ is to control .+/);
    // The orphan of the fixture, which is the set-up's.
    const inUse = (await screen.findAllByTestId("link-grant"))[0];
    expect(within(inUse).queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(within(inUse).queryByRole("checkbox")).toBeNull();
    expect(inUse).toHaveTextContent("Being set up");
    ui.answer(LINKS, { status: 200, body: { operations: [setUp({ ended_at: "2030-01-01T00:05:00Z" })] } });
    ui.controller.applyEvent({ type: "link_progress", data: { operation: "elsewhere", seq: 4, phase: "failed", code: "link_node_asleep" } });
    await waitFor(() => expect(screen.queryByTestId("links-running")).toBeNull(), { timeout: 3000 });
    expect(screen.queryByText("Being set up")).toBeNull();
  });

  it("learns one that begins while the tab is open", async () => {
    const ui = open({ answers: { [LINKS]: { status: 200, body: { operations: [] } } } });
    await cards();
    ui.answer(LINKS, { status: 200, body: { operations: [setUp()] } });
    ui.controller.applyEvent({ type: "link_progress", data: { operation: "elsewhere", seq: 1, phase: "started" } });
    expect(await screen.findByTestId("links-running", undefined, { timeout: 3000 })).toBeInTheDocument();
  });

  it("lists a removal of somebody else beside the own one", async () => {
    const x = await removing();
    const own = x.calls()[0][0].operation;
    const removal = (operation: string) => setUp({ operation, kind: "remove", progress: { operation, seq: 1, phase: "step", step: "read", node_id_hex: SWITCH } });
    x.ui.client.linkOperations = async () => ({ operations: [removal(own), removal("elsewhere")] }) as never;
    x.ui.controller.applyEvent({ type: "link_progress", data: { operation: "elsewhere", seq: 1, phase: "started" } });
    const list = await screen.findByTestId("links-running", undefined, { timeout: 3000 });
    expect(list.textContent!.match(/Removal: /g)).toHaveLength(1);
  });

  it("says how the set-up page's operation ended, when that page was left", async () => {
    const ui = testUI({ fixtures: FIXTURES, t: createTranslator(() => "en") });
    let refuse: (e: unknown) => void = () => {};
    ui.client.createLinks = () => new Promise<LinkResult>((_, reject) => (refuse = reject));
    const run = linkRunOf(ui.client, ui.controller);
    void run.create({ node_id_hex: SWITCH, endpoint: 1 }, [{ node_id_hex: LIGHT, endpoint: 1, clusters_hex: ["0x0006"] }], { changes: [], plan: "p" } as never);
    render(Harness, { ui, page: Links });
    expect(await screen.findByTestId("link-setup")).toHaveTextContent("A link is being set up");
    refuse(new ApiError(502, "asleep", { code: "link_node_asleep", title: "asleep", status: 502, type: "x", node_id_hex: SWITCH }));
    await waitFor(() => expect(screen.getByTestId("link-setup")).toHaveTextContent("The set-up did not go through"));
    await fireEvent.click(within(screen.getByTestId("link-setup")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByTestId("link-setup")).toBeNull());
    expect(run.record).toBeNull();
  });
});
