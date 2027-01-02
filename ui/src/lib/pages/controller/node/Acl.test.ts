// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The access list tab: an edit the node refuses stays, and a write names
// only the members the contract has.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../../test/Harness.svelte";
import { body, testUI } from "../../../../test/support";
import type { ControllerNodeDetail } from "../../../api/client";
import Acl from "./Acl.svelte";
import Bindings from "./Bindings.svelte";

afterEach(cleanup);

const L = "0000000000000011";
const id = (s: string) => s.padStart(16, "0");
const e = (subject: string, privilege = "operate", extra: object = {}) => ({ privilege, auth_mode: "case", subjects_hex: [id(subject)], targets: [], ...extra });
const ADMIN = e("1B669", "administer");
const list = (version: number, entries: unknown[]) => ({ status: 200, body: { data_version: version, entries } });
const GET = `GET /controller/nodes/${L}/acl`;
const PUT = `PUT /controller/nodes/${L}/acl`;

async function show(entries: unknown[], put: { status: number; body?: unknown }) {
  const ui = testUI({ fixtures: ["controller-status.200"], answers: { [GET]: list(7, entries), [PUT]: put } });
  render(Harness, { ui, page: Acl, pageProps: { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") } });
  await screen.findByTestId("acl-entries");
  return ui;
}
async function add(subject: string) {
  await fireEvent.input(screen.getByLabelText("controller.acl.subjects"), { target: { value: subject } });
  await fireEvent.click(screen.getByText("controller.acl.add_entry"));
}
const save = () => fireEvent.click(screen.getByText("common.save"));
const saveOpen = () => waitFor(() => expect(screen.getByText("common.save").closest("button")).toBeEnabled());
const puts = (ui: ReturnType<typeof testUI>) => ui.sent.filter((s) => s.method === "PUT").map((s) => s.body);

describe("an access list the node refuses", () => {
  it("keeps the edit and says why beside it, until a write is taken", async () => {
    const ui = await show([ADMIN], { status: 200, body: { status: 0x89 } });
    await add("A3");
    await save();
    expect(await screen.findByTestId("acl-refused")).toHaveTextContent('controller.list.refused:{"status":"RESOURCE_EXHAUSTED (0x89)"}');
    await saveOpen();
    expect(screen.getByTestId("acl-entries")).toHaveTextContent(id("A3"));
    expect(screen.getByText("controller.list.unsaved").closest("li")).toHaveTextContent(id("A3"));
    ui.answer(PUT, { status: 200, body: { status: 0 } });
    ui.answer(GET, list(9, [ADMIN, e("A3")]));
    await save();
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.acl.saved"));
    await waitFor(() => expect(screen.queryByTestId("acl-refused")).toBeNull());
    expect(screen.queryByText("controller.list.unsaved")).toBeNull();
  });

  it("is no unsaved edit once the node took it, also where the read after it fails", async () => {
    const ui = await show([ADMIN], { status: 200, body: { status: 0 } });
    await add("A3");
    expect(ui.unsaved.any()).toBe(true);
    ui.answer(GET, { status: 500, body: { type: "x", title: "x", status: 500, code: "internal" } });
    await save();
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.acl.saved"));
    await waitFor(() => expect(ui.unsaved.any()).toBe(false));
  });

  it("keeps an entry of the edit the node dropped with the refusal, and what somebody else added", async () => {
    const ui = await show([ADMIN, e("A1")], { status: 200, body: { status: 0x89 } });
    await add("A3");
    ui.answer(GET, list(8, [ADMIN, e("A2")]));
    await save();
    await screen.findByTestId("acl-refused");
    await saveOpen();
    await save();
    await waitFor(() => expect(puts(ui)).toHaveLength(2));
    expect(puts(ui)[1]).toEqual({ data_version: 8, entries: [ADMIN, e("A1"), e("A3"), e("A2")] });
  });
});

describe("a list read from a newer server", () => {
  it("is written with the members the contract names only", async () => {
    const ui = await show([ADMIN, e("A1", "operate", { added_later: true, fabric_index: 1, targets: [{ endpoint: 1, added_later: 1 }] })], { status: 200, body: { status: 0 } });
    await add("A3");
    await save();
    await waitFor(() => expect(puts(ui)).toHaveLength(1));
    expect(puts(ui)[0]).toEqual({ data_version: 7, entries: [ADMIN, e("A1", "operate", { targets: [{ endpoint: 1 }] }), e("A3")] });
  });

  it("of bindings too", async () => {
    const path = `/controller/nodes/${L}/bindings`;
    const ui = testUI({
      answers: {
        [`GET ${path}`]: { status: 200, body: { endpoints: [{ endpoint: 1, data_version: 5, bindings: [{ node_id_hex: id("B1"), endpoint: 1, added_later: 1, fabric_index: 1 }] }] } },
        [`PUT ${path}`]: { status: 200, body: { status: 0 } },
      },
    });
    render(Harness, { ui, page: Bindings, pageProps: { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") } });
    await fireEvent.input(await screen.findByLabelText("controller.bindings.target"), { target: { value: "g:7" } });
    await fireEvent.click(screen.getByText("controller.bindings.add"));
    await waitFor(() => expect(puts(ui)).toHaveLength(1));
    expect(puts(ui)[0]).toEqual({ endpoint: 1, data_version: 5, bindings: [{ node_id_hex: id("B1"), endpoint: 1 }, { group: 7 }] });
  });
});
