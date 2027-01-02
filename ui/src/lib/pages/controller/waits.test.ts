// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// What the pages send through the context's wake, and what they make of an
// answer that comes long after it was asked for.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import type { Component } from "svelte";
import Harness from "../../../test/Harness.svelte";
import NodeHarness from "../../../test/NodeHarness.svelte";
import { fakeWake, wakeEntry } from "../../../test/fake-wake.svelte";
import { body, fixtureFetch, testUI, type TestUI } from "../../../test/support";
import { ApiError, createClient, type AclEntry, type AclEntryList, type ControllerNodeDetail, type ControllerNodeList, type ControllerStatus, type IcdState, type NodeWindow, type Problem } from "../../api/client";
import { nameToType } from "./format";
import { WakeNotice } from "../../kit";
import Nodes from "./Nodes.svelte";
import RenameNode from "./RenameNode.svelte";
import Acl from "./node/Acl.svelte";
import Bindings from "./node/Bindings.svelte";
import Fabrics from "./node/Fabrics.svelte";
import Icd from "./node/Icd.svelte";
import Window from "./node/Window.svelte";
import { windowCodesOf } from "./node/window-codes";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ID = "0000000000000011";
const detail = () => body<ControllerNodeDetail>("controller-node.200");
const settled = () => new Promise((r) => setTimeout(r, 20));
const FIXTURES = ["controller-status.200", "controller-nodes.200", "controller-node-acl.200", "controller-node-bindings.200", "controller-node-fabrics.200", "controller-node-icd.200"];
const WINDOW: NodeWindow = { ...body<NodeWindow>("controller-node-window.200"), timeout_seconds: 900 };
const click = async (text: string) => fireEvent.click((await screen.findAllByText(text))[0]);
const inRow = async (text: string) => fireEvent.click(within((await screen.findByText("Kitchen")).closest("tr")!).getByText(text));

describe("a request that may wait goes through the context's wake, named", () => {
  const cases: [string, string, Component<any>, () => Promise<unknown>][] = [
    ["decommission", "DELETE", Nodes, () => inRow("common.remove")],
    ["interview", "POST", Nodes, () => inRow("controller.nodes.interview")],
    ["window_open", "POST", Window, () => click("controller.window.open")],
    ["window_close", "POST", Window, () => click("controller.window.close")],
    ["fabric_remove", "DELETE", Fabrics, () => click("common.remove")],
    ["acl", "PUT", Acl, async () => (await click("common.remove"), click("common.save"))],
    ["bindings", "PUT", Bindings, () => click("common.remove")],
    ["icd_unregister", "POST", Icd, () => click("controller.icd.unregister")],
  ];
  it.each(cases)("%s", async (kind, method, page, go) => {
    const ui = testUI({ fixtures: FIXTURES, answers: { [`GET /controller/nodes/${ID}/icd`]: { status: 200, body: { ...body<IcdState>("controller-node-icd.200"), registered: true } } } });
    const { subjects } = fakeWake(ui);
    await ui.controller.loadStatus();
    render(Harness, { ui, page, pageProps: page === Nodes ? {} : { nodeId: ID, detail: detail() } });
    await go();
    await waitFor(() => expect(subjects).toHaveLength(1));
    expect(subjects[0]).toMatchObject({ kind, node: ID });
    expect(subjects[0].what).toContain(`wake.kind.${kind}`);
    await waitFor(() => expect(ui.sent.filter((s) => s.method === method && s.path.includes("wake_operation=op-1"))).toHaveLength(1));
  });

  it("a name", async () => {
    const ui = testUI();
    const { subjects } = fakeWake(ui);
    render(Harness, { ui, page: RenameNode, pageProps: { node: detail().node, onDone: () => {}, onCancel: () => {} } });
    await fireEvent.input(screen.getByTestId("rename-label"), { target: { value: "Porch" } });
    await click("common.save");
    await waitFor(() => expect(subjects).toHaveLength(1));
    expect(subjects[0]).toMatchObject({ kind: "write", node: ID });
    expect(JSON.stringify(subjects[0])).not.toContain("Porch");
  });
});

describe("a read of a sleeping device", () => {
  const ASLEEP = { code: "node_asleep", title: "asleep", status: 502, type: "x", node_id_hex: ID, next_check_in: "2030-05-04T10:00:00Z" };
  it.each([
    ["acl", Acl],
    ["bindings", Bindings],
    ["fabrics", Fabrics],
  ] as [string, Component<any>][])("says when it is expected and can be asked again; it never waits: %s", async (path, page) => {
    const ui = testUI({ answers: { [`GET /controller/nodes/${ID}/${path}`]: { status: 502, body: ASLEEP } } });
    const { subjects } = fakeWake(ui);
    render(Harness, { ui, page, pageProps: { nodeId: ID, detail: detail() } });
    expect(await screen.findByText(/controller\.asleep\.refused_until/)).toBeInTheDocument();
    await fireEvent.click(screen.getByRole("button", { name: "controller.links.read_again" }));
    await waitFor(() => expect(ui.sent).toHaveLength(2));
    expect(subjects).toEqual([]);
  });
});

describe("the codes of a window that opened after its tab was left", () => {
  async function left() {
    const ui = testUI();
    fakeWake(ui);
    let answer: (w: NodeWindow) => void = () => {};
    ui.client.openNodeWindow = () => new Promise((r) => (answer = r));
    const open = () => render(Harness, { ui, page: Window, pageProps: { nodeId: ID } });
    open();
    await click("controller.window.open");
    cleanup();
    return { ui, open, answer: () => answer(WINDOW) };
  }

  it("come to the tab that is open again by then", async () => {
    const { open, answer } = await left();
    open();
    answer();
    expect(await screen.findByText(WINDOW.manual_code)).toBeInTheDocument();
  });

  it("are on every visit until the window's time is up", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const { open, answer } = await left();
    answer();
    await settled();
    vi.setSystemTime(Date.now() + 60_000);
    open();
    expect(await screen.findByText(WINDOW.manual_code)).toBeInTheDocument();
    expect(screen.getByTestId("window-left")).toHaveTextContent('"seconds":840');
    cleanup();
    open();
    expect(screen.getByTestId("window-left")).toHaveTextContent('"seconds":840');
    await vi.advanceTimersByTimeAsync(840_000);
    expect(screen.queryByTestId("node-window")).toBeNull();
    expect(screen.getByText("controller.window.expired")).toBeInTheDocument();
  });

  it("are gone once the window is, and after a sign-out", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const late = await left();
    late.answer();
    await settled();
    vi.setSystemTime(Date.now() + 901_000);
    late.open();
    expect(screen.queryByTestId("node-window")).toBeNull();
    cleanup();
    for (const first of ["reset", "answer"]) {
      const out = await left();
      if (first === "reset") out.ui.reset();
      out.answer();
      await settled();
      if (first === "answer") out.ui.reset();
      out.open();
      expect(screen.queryByTestId("node-window"), first).toBeNull();
      cleanup();
    }
  });
});

describe("a form whose request ends after the tab was left", () => {
  /** The access list, with one entry added and its write under way. */
  async function aclLeft() {
    const ui = testUI();
    const fake = fakeWake(ui);
    const at = { held: body<AclEntryList>("controller-node-acl.200"), end: (_err?: unknown) => {} };
    ui.client.nodeAcl = async () => structuredClone(at.held);
    ui.client.setNodeAcl = (_id, list) =>
      new Promise((done, fail) => {
        at.end = (err) => {
          if (err) return fail(err);
          at.held = { ...at.held, data_version: 99, entries: JSON.parse(JSON.stringify(list)) as AclEntry[] };
          done({ status: 0 } as never);
        };
      });
    const open = () => render(Harness, { ui, page: Acl, pageProps: { nodeId: ID, detail: detail() } });
    const add = async (id: string) => {
      await fireEvent.input(await screen.findByLabelText("controller.acl.subjects"), { target: { value: id } });
      await fireEvent.click(screen.getByText("controller.acl.add_entry"));
    };
    open();
    await add("A1");
    await click("common.save");
    await settled();
    return { ui, fake, at, open, add };
  }

  it("keeps what was changed in the access list since", async () => {
    const { ui, at, open, add } = await aclLeft();
    cleanup();
    open();
    await add("B2");
    await settled();
    at.end();
    await waitFor(() => expect(screen.getAllByText("controller.list.unsaved")).toHaveLength(1));
    expect(screen.getByText("controller.list.unsaved").closest("li")).toHaveTextContent("B2");
    expect(ui.unsaved.any()).toBe(true);
  });

  it("follows a list somebody else changed, also where the notice reports the refusal", async () => {
    const { ui, fake, at } = await aclLeft();
    at.held = { ...at.held, data_version: 77, entries: at.held.entries.map((e) => ({ ...e, privilege: "view" as const })) };
    fake.wake.told = () => true;
    at.end(new ApiError(409, "changed", { code: "conflict", title: "changed", status: 409, type: "x" } as Problem));
    expect(await screen.findByTestId("acl-conflict")).toBeInTheDocument();
    expect(ui.toastSpy.error).not.toHaveBeenCalled();
  });

  it("keeps another name typed since", async () => {
    const ui = testUI();
    fakeWake(ui);
    let answer: () => void = () => {};
    ui.client.writeAttribute = () => new Promise((r) => (answer = () => r({ status: 0 } as never)));
    const open = () => render(Harness, { ui, page: RenameNode, pageProps: { node: detail().node, onDone: () => {}, onCancel: () => {} } });
    const type = (v: string) => fireEvent.input(screen.getByTestId("rename-label"), { target: { value: v } });
    open();
    await type("Porch");
    await click("common.save");
    cleanup();
    open();
    await type("Attic");
    answer();
    await settled();
    expect(screen.getByTestId("rename-label")).toHaveValue("Attic");
  });
});

it("a tab reads again when a request to its device has ended", async () => {
  const ui = testUI({ fixtures: FIXTURES, answers: { [`GET /controller/nodes/${ID}`]: { status: 200, body: detail() } } });
  const fake = fakeWake(ui);
  const reads = () => ui.sent.filter((s) => s.path.endsWith("/fabrics")).length;
  fake.show(wakeEntry({ id: "before", state: "ended", left: null }));
  render(NodeHarness, { ui, nodeId: ID, tab: "fabrics" });
  await waitFor(() => expect(reads()).toBe(1));
  await settled();
  const running = wakeEntry({ own: false });
  fake.show(running);
  await settled();
  expect(reads()).toBe(1);
  const end = { ...running, state: "ended" as const, left: null };
  fake.show({ ...end, subject: { ...end.subject, node: "0000000000000012" }, id: "other" }, { ...end, id: "unsent", outcome: { ok: false, sent: false, text: "" } });
  await settled();
  expect(reads()).toBe(1);
  fake.show({ ...end, outcome: { ok: true, sent: true, text: "" } });
  await waitFor(() => expect(reads()).toBe(2));
  fake.show();
  await settled();
  expect(reads()).toBe(2);
});

it("an error the notice reports is not reported twice", async () => {
  const ui = testUI();
  const { wake } = fakeWake(ui);
  const err = new ApiError(502, "asleep", undefined);
  wake.run = async () => Promise.reject(err);
  wake.told = (e) => e === err;
  render(Harness, { ui, page: Window, pageProps: { nodeId: ID } });
  await click("controller.window.open");
  await waitFor(() => expect(screen.getByText("controller.window.open")).toBeEnabled());
  expect(ui.toastSpy.error).not.toHaveBeenCalled();
});

describe("with the context's own wake", () => {
  const problem = (code: string) => ({ code, title: code, status: 409, type: "x", node_id_hex: ID });
  async function removal() {
    const status = body<ControllerStatus>("controller-status.200");
    const held: ((r: Response) => void)[] = [];
    const cancels: ((r: Response) => void)[] = [];
    const ff = fixtureFetch(FIXTURES);
    const client = createClient("/api/v1", (url, init) => {
      const path = String(url);
      if (path.endsWith("/controller/status")) return Promise.resolve(Response.json({ ...status, capabilities: { ...status.capabilities, wake_operations: true } }));
      if (path.includes("wake_operation=")) return new Promise((r) => held.push(r));
      if (path.includes("/wake/operations/")) return new Promise((r) => cancels.push(r));
      if (init?.method === "DELETE") return Promise.resolve(Response.json({ ...problem("node_asleep"), status: 502 }, { status: 502 }));
      return ff.fetch(path, init);
    });
    const ui = testUI({ client });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: WakeNotice });
    const page = render(Harness, { ui, page: Nodes });
    await inRow("common.remove");
    await click("wake.send");
    await waitFor(() => expect(held).toHaveLength(1));
    page.unmount();
    expect(screen.getByTestId("wake-entry")).toHaveTextContent("wake.waiting");
    await click("common.cancel");
    await waitFor(() => expect(cancels).toHaveLength(1));
    return { ui, held, cancels, notice: () => screen.getByTestId("wake-entry") };
  }

  it("a removal goes on in sight when its page is left, and a cancel in time ends it", async () => {
    const { ui, cancels, notice } = await removal();
    cancels[0](new Response(null, { status: 204 }));
    await waitFor(() => expect(notice()).toHaveTextContent("wake.nothing_sent"));
    await settled();
    expect(ui.toastSpy.success).not.toHaveBeenCalled();
    expect(ui.toastSpy.error).not.toHaveBeenCalled();
    await click("common.close");
    await waitFor(() => expect(screen.queryByTestId("wake-entry")).toBeNull());
  });

  it("a cancel that comes too late says so, and the end is told", async () => {
    const { held, cancels, notice } = await removal();
    cancels[0](Response.json(problem("conflict"), { status: 409 }));
    await waitFor(() => expect(notice()).toHaveTextContent("wake.already_sent"));
    held[0](new Response(null, { status: 204 }));
    await waitFor(() => expect(notice()).toHaveTextContent("wake.succeeded"));
  });
});

describe("an offer taken up after the page shows another node", () => {
  const OTHER = "0000000000000012";
  /** Keeps each request until the user lets it wait. */
  const offered = (ui: TestUI) => {
    const { wake } = fakeWake(ui);
    const sends: (() => void)[] = [];
    wake.run = (_, request) => new Promise((done, fail) => sends.push(() => void request(ui.client, "op-1").then(done, fail)));
    return sends;
  };
  it.each([
    ["window", () => click("controller.window.open")],
    ["fabrics", () => click("common.remove")],
    ["icd", () => click("controller.icd.unregister")],
    ["bindings", () => click("common.remove")],
    ["acl", async () => (await click("common.remove"), click("common.save"))],
  ] as [string, () => Promise<unknown>][])("goes to the node it was made for: %s", async (tab, go) => {
    const ui = testUI({ fixtures: FIXTURES, answers: { [`GET /controller/nodes/${ID}`]: { status: 200, body: detail() }, [`GET /controller/nodes/${ID}/icd`]: { status: 200, body: body<IcdState>("controller-node-icd.200") } } });
    const sends = offered(ui);
    const view = render(NodeHarness, { ui, nodeId: ID, tab });
    await screen.findByTestId("node-title");
    await settled();
    await go();
    await waitFor(() => expect(sends).toHaveLength(1));
    await view.rerender({ ui, nodeId: OTHER, tab });
    await settled();
    sends[0]();
    await settled();
    const sent = ui.sent.filter((s) => s.path.includes("wake_operation="));
    expect(sent).toHaveLength(1);
    expect(sent[0].path).toContain(`/nodes/${ID}/`);
  });

  it("a name goes to the node it was typed for", async () => {
    const ui = testUI({ fixtures: FIXTURES });
    const sends = offered(ui);
    render(Harness, { ui, page: Nodes });
    await inRow("controller.rename.action");
    await fireEvent.input(screen.getByTestId("rename-label"), { target: { value: "Porch" } });
    await click("common.save");
    await waitFor(() => expect(sends).toHaveLength(1));
    await fireEvent.click(within(screen.getByText("Contact Sensor").closest("tr")!).getByTestId("node-rename"));
    sends[0]();
    await settled();
    expect(ui.sent.filter((s) => s.method === "PUT").map((s) => s.path)).toEqual([expect.stringContaining(`/nodes/${ID}/`)]);
  });
});

it("a name written for one node leaves the form open for another alone", async () => {
  const ui = testUI({ fixtures: FIXTURES });
  fakeWake(ui);
  let answer = () => {};
  ui.client.writeAttribute = () => new Promise((r) => (answer = () => r({ status: 0 } as never)));
  render(Harness, { ui, page: Nodes });
  await screen.findByText("Kitchen");
  const buttons = screen.getAllByTestId("node-rename");
  await fireEvent.click(buttons[0]);
  await fireEvent.input(screen.getByTestId("rename-label"), { target: { value: "Porch" } });
  await click("common.save");
  await fireEvent.click(buttons[1]);
  await fireEvent.input(screen.getByTestId("rename-label"), { target: { value: "Attic" } });
  answer();
  await settled();
  expect(screen.getByTestId("rename-label")).toHaveValue("Attic");
});

describe("codes kept for the next visit", () => {
  it("go when the window is closed", async () => {
    const ui = testUI();
    fakeWake(ui);
    let answer: (w: NodeWindow) => void = () => {};
    ui.client.openNodeWindow = () => new Promise((r) => (answer = r));
    ui.client.closeNodeWindow = async () => undefined;
    const open = () => render(Harness, { ui, page: Window, pageProps: { nodeId: ID } });
    open();
    await click("controller.window.open");
    cleanup();
    open();
    answer(WINDOW);
    await settled();
    await fireEvent.click(screen.getAllByText("controller.window.close")[0]);
    await settled();
    cleanup();
    open();
    await settled();
    expect(screen.queryByText(WINDOW.manual_code)).toBeNull();
  });

  it("are not held past the window's time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const codes = windowCodesOf(testUI().controller);
    codes.opening(ID)(WINDOW);
    await vi.advanceTimersByTimeAsync(899_000);
    codes.opening("0000000000000012")(WINDOW);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(codes.of(ID)).toBe("expired");
    expect(codes.of("0000000000000012")).toMatchObject({ win: WINDOW });
    codes.close("0000000000000012");
    expect(codes.of("0000000000000012")).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("an access list read anew and edited keeps the entry that a late write added", async () => {
  const ui = testUI();
  fakeWake(ui);
  const at = { held: body<AclEntryList>("controller-node-acl.200"), end: () => {} };
  ui.client.nodeAcl = async () => structuredClone(at.held);
  ui.client.setNodeAcl = (_id, list) =>
    new Promise((done) => {
      at.end = () => {
        at.held = { ...at.held, data_version: 99, entries: JSON.parse(JSON.stringify(list)) as AclEntry[] };
        done({ status: 0 } as never);
      };
    });
  const open = () => render(Harness, { ui, page: Acl, pageProps: { nodeId: ID, detail: detail() } });
  const add = async (id: string) => {
    await fireEvent.input(await screen.findByLabelText("controller.acl.subjects"), { target: { value: id } });
    await fireEvent.click(screen.getByText("controller.acl.add_entry"));
  };
  open();
  await add("A1");
  await click("common.save");
  await settled();
  cleanup();
  ui.unsaved.discard();
  open();
  await add("B2");
  await settled();
  at.end();
  await waitFor(() => expect(screen.getByTestId("acl-entries")).toHaveTextContent("00000000000000A1"));
  expect(screen.getByText("controller.list.unsaved").closest("li")).toHaveTextContent("00000000000000B2");
});

describe("a removal without the device, confirmed after the device came back", () => {
  it.each([
    ["the server says so", true],
    ["the list says so", false],
  ])("sends nothing and says why: %s", async (_, read) => {
    const list = body<ControllerNodeList>("controller-nodes.200");
    Object.assign(list.nodes[0], { connection: "reconnecting", asleep: false });
    const ui = testUI({ fixtures: ["controller-status.200"], answers: { "GET /controller/nodes": { status: 200, body: list } } });
    let yes: (v: string) => void = () => {};
    ui.confirmSpy.mockImplementation(() => new Promise((r) => (yes = r)));
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Nodes });
    await click("controller.nodes.forget_local");
    const now = detail();
    now.node.connection = "connected";
    if (read) ui.answer(`GET /controller/nodes/${ID}`, { status: 200, body: now });
    else {
      ui.answer("GET /controller/nodes", { status: 200, body: { ...list, nodes: [{ ...list.nodes[0], connection: "connected" }] } });
      await ui.controller.loadNodes();
    }
    yes("Kitchen");
    await waitFor(() => expect(ui.toastSpy.info).toHaveBeenCalledWith(expect.stringContaining("controller.nodes.forget_local_back")));
    expect(ui.sent.filter((s) => s.method !== "GET")).toEqual([]);
  });
});

describe("the text that confirms a removal", () => {
  const node = (id: string, node_label: string, product_name = "") => ({ node_id_hex: id, node_label, product_name });
  it("is the name where it says which device, else the id", () => {
    const lamp = node("11", "Lamp");
    expect(nameToType(lamp, [lamp, node("12", "Lamp 2")])).toBe("Lamp");
    expect(nameToType(lamp, [lamp, node("12", " Lamp")])).toBe("0x11");
    expect(nameToType(lamp, [lamp, node("12", "", "Lamp")])).toBe("0x11");
    expect(nameToType(node("11", "Ku\u0308che / B\u00fcro"), [])).toBe("Ku\u0308che / B\u00fcro");
  });
  it.each(["Lamp\u200b", "\u200b", "La\u00admp", "\u202eLamp", "Lamp\u2800", "L\u0007amp", "  "])("is the id for a name with what does not show: %j", (label) => {
    expect(nameToType(node("11", label), [])).toBe("0x11");
  });
});

describe("a request that waited", () => {
  const P = `/controller/nodes/${ID}`;
  const OP = "?wake_operation=op-1";
  const cases: [string, Component<any>, () => Promise<unknown>, string, number][] = [
    ["removal", Nodes, () => inRow("common.remove"), `DELETE ${P}`, 204],
    ["window", Window, () => click("controller.window.close"), `POST ${P}/window/close`, 204],
    ["fabric", Fabrics, () => click("common.remove"), `DELETE ${P}/fabrics/2`, 204],
    ["access list", Acl, async () => (await click("common.remove"), click("common.save")), `PUT ${P}/acl`, 200],
    ["bindings", Bindings, () => click("common.remove"), `PUT ${P}/bindings`, 200],
    ["registration", Icd, () => click("controller.icd.unregister"), `POST ${P}/icd/unregister`, 200],
  ];
  const run = async (page: Component<any>, go: () => Promise<unknown>, key: string, status: number, answer: object, waits: boolean) => {
    const ui = testUI({ fixtures: FIXTURES, answers: { [`GET ${P}/icd`]: { status: 200, body: body<IcdState>("controller-node-icd.200") } } });
    if (waits) fakeWake(ui);
    await ui.controller.loadStatus();
    ui.answer(key + (waits ? OP : ""), { status, body: status === 200 ? answer : undefined });
    render(Harness, { ui, page, pageProps: page === Nodes ? {} : { nodeId: ID, detail: detail() } });
    await go();
    const method = key.split(" ")[0];
    await waitFor(() => expect(ui.sent.some((s) => s.method === method && `${s.method} ${s.path}`.startsWith(key.replace(" ", " /api/v1")))).toBe(true));
    await settled();
    return ui.toastSpy;
  };
  it.each(cases)("is reported by the notice alone, one that did not by the page: %s", async (_, page, go, key, status) => {
    const ok = key.includes("icd") ? { ...body<IcdState>("controller-node-icd.200"), registered: false } : { status: 0 };
    const told = await run(page, go, key, status, ok, true);
    expect(told.success).not.toHaveBeenCalled();
    expect(told.error).not.toHaveBeenCalled();
    cleanup();
    expect((await run(page, go, key, status, ok, false)).success).toHaveBeenCalledTimes(1);
  });
  it.each(cases.filter(([, , , key]) => key.startsWith("PUT")))("also where the device refused it: %s", async (_, page, go, key, status) => {
    expect((await run(page, go, key, status, { status: 1 }, true)).error).not.toHaveBeenCalled();
    cleanup();
    expect((await run(page, go, key, status, { status: 1 }, false)).error).toHaveBeenCalledTimes(1);
  });
});

describe("a request that ended in success without an answer", () => {
  /** Sends each request; only ends tells of its success. */
  function unanswered(ui: TestUI) {
    const ends: (() => void)[] = [];
    fakeWake(ui).wake.run = (_, request, settle) => {
      void request(ui.client, "op-1").catch(() => {});
      ends.push(() => settle?.());
      return new Promise<never>(() => {});
    };
    return ends;
  }
  const field = (label: string, value: string) => fireEvent.input(screen.getAllByLabelText(label)[0], { target: { value } });
  const forms: [string, Component<any>, Record<string, unknown>, (value: string) => Promise<unknown>, () => Promise<unknown>][] = [
    ["name", RenameNode, { node: detail().node, onDone: () => {}, onCancel: () => {} }, (v) => fireEvent.input(screen.getByTestId("rename-label"), { target: { value: v } }), () => click("common.save")],
    ["binding", Bindings, { nodeId: ID, detail: detail() }, async (v) => (await settled(), await screen.findAllByText("controller.bindings.add"), await field("controller.bindings.target", v), field("controller.bindings.endpoint", "1")), async () => fireEvent.click(screen.getAllByText("controller.bindings.add")[0])],
  ];
  it.each(forms)("is no unsaved input any more, also after the tab was left; what was typed since is: %s", async (_, page, pageProps, type, send) => {
    for (const left of [false, true]) {
      for (const since of [false, true]) {
        const ui = testUI({ fixtures: FIXTURES });
        const ends = unanswered(ui);
        render(Harness, { ui, page, pageProps });
        await type("A1");
        await send();
        await waitFor(() => expect(ends).toHaveLength(1));
        expect(ui.unsaved.any()).toBe(true);
        if (left) {
          cleanup();
          if (since) render(Harness, { ui, page, pageProps });
        }
        if (since) await type("B2");
        ends[0]();
        await settled();
        expect(ui.unsaved.any(), `left ${left}, since ${since}`).toBe(since);
        cleanup();
      }
    }
  });

  async function acl() {
    const ui = testUI();
    const at = { held: { ...body<AclEntryList>("controller-node-acl.200"), data_version: 7 } };
    ui.client.nodeAcl = async () => structuredClone(at.held);
    ui.client.setNodeAcl = async (_id, list, version) => {
      if (version !== at.held.data_version) throw new ApiError(409, "changed", { code: "conflict", title: "changed", status: 409, type: "x" } as Problem);
      at.held = { ...at.held, data_version: version + 1, entries: JSON.parse(JSON.stringify(list)) as AclEntry[] };
      return { status: 0 } as never;
    };
    const ends = unanswered(ui);
    const open = () => render(Harness, { ui, page: Acl, pageProps: { nodeId: ID, detail: detail() } });
    const add = async (id: string) => {
      await fireEvent.input(await screen.findByLabelText("controller.acl.subjects"), { target: { value: id } });
      await fireEvent.click(screen.getByText("controller.acl.add_entry"));
    };
    open();
    await add("A1");
    await click("common.save");
    await waitFor(() => expect(ends).toHaveLength(1));
    const { wake } = ui;
    // From now on requests are answered.
    const answered = () => void (wake.run = fakeWake(ui).wake.run);
    return { ui, at, ends, open, add, answered };
  }

  it.each([false, true])("leaves an access list that can be changed again, and blames nobody: left %s", async (left) => {
    const { ui, at, ends, open, add, answered } = await acl();
    cleanup();
    if (left) {
      ends[0]();
      expect(ui.unsaved.any()).toBe(false);
      open();
    } else {
      open();
      await settled();
      ends[0]();
      await settled();
      expect(ui.unsaved.any()).toBe(false);
    }
    await add("C3");
    answered();
    await click("common.save");
    await waitFor(() => expect(ui.unsaved.any()).toBe(false));
    const subjects = at.held.entries.flatMap((e) => e.subjects_hex ?? []);
    expect(subjects).toEqual(expect.arrayContaining(["00000000000000A1", "00000000000000C3"]));
    expect(screen.queryByTestId("acl-conflict")).toBeNull();
  });

  it("still says so where somebody did change the access list", async () => {
    const { ui, at, ends, open, add, answered } = await acl();
    cleanup();
    open();
    await settled();
    ends[0]();
    await add("C3");
    at.held = { ...at.held, data_version: 500, entries: at.held.entries.slice(1) };
    answered();
    await click("common.save");
    expect(await screen.findByTestId("acl-conflict")).toBeInTheDocument();
    expect(ui.unsaved.any()).toBe(true);
  });

  const named = (e: AclEntry[]) => e.flatMap((x) => x.subjects_hex.map((s) => s.replace(/^0+/, "")));
  const entryOf = (id: string, like: AclEntry): AclEntry => ({ ...like, privilege: "operate", subjects_hex: [id.padStart(16, "0")], targets: [] });

  it.each([true, false])("leaves an access list read since as it was read, and the next save removes nobody's entry; the list can be read then: %s", async (readable) => {
    const { ui, at, ends, open, add, answered } = await acl();
    cleanup();
    // The device took A1; then another administrator added C9.
    at.held = { ...at.held, data_version: 9, entries: [...at.held.entries, entryOf("C9", at.held.entries[0])] };
    open();
    await waitFor(() => expect(screen.getByTestId("acl-entries")).toHaveTextContent("C9"));
    const read = ui.client.nodeAcl;
    if (!readable) ui.client.nodeAcl = async () => Promise.reject(new ApiError(502, "asleep", undefined));
    ends[0]();
    await settled();
    expect(screen.getByTestId("acl-entries")).toHaveTextContent("C9");
    await add("D4");
    answered();
    await click("common.save");
    await waitFor(() => expect(named(at.held.entries)).toContain("D4"));
    expect(named(at.held.entries)).toEqual(expect.arrayContaining(["A1", "C9", "D4"]));
    ui.client.nodeAcl = read;
  });

  it.each([7, undefined])("does not let a list from before it remove what it added, where the list cannot be read: version %s", async (version) => {
    const ui = testUI();
    const before = { ...body<AclEntryList>("controller-node-acl.200"), data_version: version };
    const at = { held: before as AclEntryList };
    ui.client.nodeAcl = async () => structuredClone(at.held);
    const puts: string[][] = [];
    ui.client.setNodeAcl = async (_id, list, v) => {
      puts.push(named(list as AclEntry[]));
      if (v !== at.held.data_version) throw new ApiError(409, "changed", { code: "conflict", title: "changed", status: 409, type: "x" } as Problem);
      at.held = { data_version: version && version + puts.length, entries: JSON.parse(JSON.stringify(list)) as AclEntry[] };
      return { status: 0 } as never;
    };
    const ends = unanswered(ui);
    const open = () => render(Harness, { ui, page: Acl, pageProps: { nodeId: ID, detail: detail() } });
    const add = async (id: string) => {
      await fireEvent.input(await screen.findByLabelText("controller.acl.subjects"), { target: { value: id } });
      await fireEvent.click(screen.getByText("controller.acl.add_entry"));
    };
    open();
    await add("A1");
    await click("common.save");
    await waitFor(() => expect(ends).toHaveLength(1));
    cleanup();
    ui.unsaved.discard();
    const taken = at.held;
    at.held = before;
    open();
    await add("D4");
    at.held = taken;
    const read = ui.client.nodeAcl;
    ui.client.nodeAcl = async () => Promise.reject(new ApiError(502, "asleep", undefined));
    ends[0]();
    await settled();
    ui.wake.run = fakeWake(ui).wake.run;
    await click("common.save");
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalled());
    expect(named(at.held.entries)).toContain("A1");
    ui.client.nodeAcl = read;
    await click("common.save");
    await settled();
    if (ui.unsaved.any()) await click("common.save");
    await waitFor(() => expect(named(at.held.entries)).toEqual(expect.arrayContaining(["A1", "D4"])));
  });

  it("closes the window here as well, and an earlier window's codes go with a new one", async () => {
    const ui = testUI();
    const ends = unanswered(ui);
    ui.client.closeNodeWindow = async () => undefined;
    const codes = windowCodesOf(ui.controller);
    codes.opening(ID)(WINDOW);
    render(Harness, { ui, page: Window, pageProps: { nodeId: ID } });
    await fireEvent.click(screen.getAllByText("controller.window.close")[0]);
    await waitFor(() => expect(ends).toHaveLength(1));
    expect(screen.getByText(WINDOW.manual_code)).toBeInTheDocument();
    ends[0]();
    await waitFor(() => expect(screen.queryByText(WINDOW.manual_code)).toBeNull());
    cleanup();
    render(Harness, { ui, page: Window, pageProps: { nodeId: ID } });
    await click("controller.window.open");
    codes.opening(ID)(WINDOW);
    ends[1]();
    await settled();
    expect(screen.queryByTestId("node-window")).toBeNull();
  });
});

describe("an access list write that was refused", () => {
  const conflict = () => new ApiError(409, "changed", { code: "conflict", title: "changed", status: 409, type: "x" } as Problem);
  const named = (e: AclEntry[]) => e.flatMap((x) => x.subjects_hex.map((s) => s.replace(/^0+/, "")));
  async function refused() {
    const ui = testUI();
    fakeWake(ui);
    const at = { held: { ...body<AclEntryList>("controller-node-acl.200"), data_version: 7 } };
    ui.client.nodeAcl = async () => structuredClone(at.held);
    const puts: { version?: number; list: string[]; end: (answer?: { status: number }) => void }[] = [];
    ui.client.setNodeAcl = (_id, list, version) =>
      new Promise((yes, no) => puts.push({ version, list: named(list as AclEntry[]), end: (a) => (a ? yes(a as never) : no(conflict())) }));
    const open = () => render(Harness, { ui, page: Acl, pageProps: { nodeId: ID, detail: detail() } });
    const add = async (id: string) => {
      await fireEvent.input(await screen.findByLabelText("controller.acl.subjects"), { target: { value: id } });
      await fireEvent.click(screen.getByText("controller.acl.add_entry"));
    };
    open();
    await add("A1");
    await click("common.save");
    await waitFor(() => expect(puts).toHaveLength(1));
    return { ui, at, puts, open, add };
  }

  it.each([false, true])("twice, as only the version moved, is said; the second try sends the list of the first: left %s", async (left) => {
    const { ui, at, puts, open, add } = await refused();
    if (left) {
      cleanup();
      open();
      await settled();
    }
    await add("B2");
    at.held.data_version = 8;
    puts[0].end();
    await waitFor(() => expect(puts).toHaveLength(2));
    expect([puts[1].version, puts[1].list]).toEqual([8, puts[0].list]);
    at.held.data_version = 9;
    puts[1].end();
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledTimes(1));
    expect(puts).toHaveLength(2);
    // The form is locked while the tab that saves is open.
    expect(screen.getAllByText("controller.list.unsaved")).toHaveLength(left ? 2 : 1);
  });

  it("is not sent again over a list another visit read since, and says so", async () => {
    const { ui, at, puts, open } = await refused();
    cleanup();
    ui.unsaved.discard();
    at.held = { data_version: 9, entries: [...at.held.entries, { ...at.held.entries[0], subjects_hex: ["00000000000000C9"] }] };
    open();
    await waitFor(() => expect(screen.getByTestId("acl-entries")).toHaveTextContent("C9"));
    puts[0].end();
    await settled();
    expect(puts).toHaveLength(1);
    expect(ui.toastSpy.error).toHaveBeenCalledTimes(1);
  });

  it("by the device, keeps what another visit typed since", async () => {
    const { puts, open, add } = await refused();
    cleanup();
    open();
    await add("B2");
    puts[0].end({ status: 1 });
    await settled();
    expect(screen.getByTestId("acl-entries")).toHaveTextContent("B2");
  });
});
