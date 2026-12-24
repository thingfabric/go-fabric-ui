// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, fixture, testUI, type TestUI } from "../../../test/support";
import { createTranslator } from "../../i18n";
import { ApiError, type LinkList, type LinkOutcome } from "../../api/client";
import Links from "./Links.svelte";
import Nodes from "./Nodes.svelte";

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
    expect(req).toEqual({ source: { node_id_hex: SWITCH, endpoint: 1 }, targets: [{ node_id_hex: "0000000000000099", endpoint: 1, clusters_hex: ["0x0006"] }] });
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

  it("shows the wait for a sleeping switch with its countdown and cancels", async () => {
    const ui = open();
    let settle: (r: unknown) => void = () => {};
    ui.client.removeLinks = vi.fn(() => new Promise((_, reject) => (settle = reject))) as never;
    const cancel = vi.fn(async () => {});
    ui.client.cancelLinkOperation = cancel;
    await fireEvent.click(within(await cardWith("Set up")).getByRole("button", { name: /^Remove: / }));
    await waitFor(() => expect(ui.client.removeLinks).toHaveBeenCalled());
    const operation = (vi.mocked(ui.client.removeLinks).mock.calls[0][0] as { operation: string }).operation;
    const step = (o: string) =>
      ui.controller.applyEvent({ type: "link_progress", data: { operation: o, phase: "step", step: "await_wake", node_id_hex: SWITCH, remaining_seconds: 120, check_in: "2026-12-24T10:00:00Z" } });
    step("someone-else");
    expect(screen.getByRole("status")).toHaveTextContent("Starting…");
    ui.controller.applyEvent({ type: "link_progress", data: { operation, phase: "step", step: "queued", node_id_hex: SWITCH, remaining_seconds: 200 } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Waiting for another operation on"));
    expect(screen.queryByTestId("link-remaining")).toBeNull();
    step(operation);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Press a button on the device to continue."));
    expect(screen.getByRole("status")).toHaveTextContent("reports by itself by");
    expect(screen.getByTestId("link-remaining")).toHaveTextContent("2:00 left");
    expect(screen.getByRole("status")).not.toContainElement(screen.getByTestId("link-remaining"));
    for (const b of screen.getAllByRole("button", { name: /^Remove: / })) expect(b).toBeDisabled();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledWith(operation);
    const p = fixture("controller-links-create.409-cancelled").response.body as never;
    settle(new ApiError(409, "Cancelled", p));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Not removed. Nothing was changed.");
    expect(alert).toHaveTextContent("Cancelled.");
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

  it("learns the end of a removal from the stream when the request is lost", async () => {
    const ui = open();
    ui.client.removeLinks = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as never;
    await fireEvent.click(within(await cardWith("Set up")).getByRole("button", { name: /^Remove: / }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("The operation goes on there."));
    const operation = (vi.mocked(ui.client.removeLinks).mock.calls[0][0] as { operation: string }).operation;
    ui.controller.applyEvent({ type: "link_progress", data: { operation, phase: "succeeded", result: { changes: [], retries: 0, unknown_nodes: [] } } });
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("The link is removed."));
  });

  it("reloads when an operation elsewhere ended", async () => {
    const ui = open();
    await cards();
    const loads = () => ui.sent.filter((s) => s.path.endsWith("/controller/links")).length;
    const before = loads();
    ui.controller.applyEvent({ type: "link_progress", data: { operation: "elsewhere", phase: "succeeded" } });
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
