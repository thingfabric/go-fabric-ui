// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// What is typed belongs to what it is about: a page that is left and opened
// again shows it, and the context names it, without saying a secret.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../test/Harness.svelte";
import NodeHarness from "../../test/NodeHarness.svelte";
import { stubInView } from "../../test/in-view";
import { body, testUI } from "../../test/support";
import { controllerNodeScope, nodeScope } from "../unsaved.svelte";
import type { AclEntryList } from "../api/client";
import Commission from "./controller/Commission.svelte";
import LinkWizard from "./controller/links/LinkWizard.svelte";
import OnboardingInventory from "./controller/OnboardingInventory.svelte";
import Settings from "./controller/Settings.svelte";
import Selection from "./node/Selection.svelte";

beforeEach(() => void stubInView());
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

const L = "0000000000000011";
type UI = ReturnType<typeof testUI>;
const type = (el: HTMLElement, value: string) => fireEvent.input(el, { target: { value } });
const field = async (label: string) => (await screen.findByLabelText(label)) as HTMLInputElement;

/** Opens the page, types, leaves and opens it again. */
async function revisit(ui: UI, open: () => void, fill: () => Promise<unknown>, scope: string, name: string) {
  open();
  expect(ui.unsaved.any()).toBe(false);
  await fill();
  cleanup();
  expect(ui.unsaved.names(scope)).toEqual([name]);
  open();
}

describe("a page opened again", () => {
  it("shows the new entry and the edit of the access list, over the list as it is now", async () => {
    const ui = testUI({ fixtures: ["controller-node.200", "controller-node-acl.200"] });
    const scope = controllerNodeScope(L);
    const open = () => render(NodeHarness, { ui, nodeId: L, tab: "acl" });
    open();
    await type(await field("controller.acl.subjects"), "1234");
    await fireEvent.click(screen.getByText("controller.acl.add_entry"));
    await type(await field("controller.acl.target_endpoint"), "7");
    cleanup();
    expect(ui.unsaved.names(scope)).toEqual(["unsaved.name.acl", "unsaved.name.acl"]);
    const now = body<AclEntryList>("controller-node-acl.200");
    now.entries.push({ ...now.entries[0], privilege: "view", subjects_hex: ["00000000000000AA"] });
    now.data_version = 99;
    ui.answer(`GET /controller/nodes/${L}/acl`, { status: 200, body: now });
    open();
    await waitFor(() => expect(screen.getByTestId("acl-entries")).toHaveTextContent("00000000000000AA"));
    expect(screen.getByTestId("acl-entries")).toHaveTextContent("0000000000001234");
    expect(screen.getByTestId("acl-conflict")).toBeInTheDocument();
    expect(await field("controller.acl.target_endpoint")).toHaveValue("7");
  });

  it("shows a binding's fields", async () => {
    const ui = testUI({ fixtures: ["controller-node.200", "controller-node-bindings.200"] });
    const node = L;
    const open = () => render(NodeHarness, { ui, nodeId: node, tab: "bindings" });
    const target = async () => (await screen.findAllByLabelText("controller.bindings.target"))[0];
    await revisit(ui, open, async () => type(await target(), "g:12"), controllerNodeScope(node), "unsaved.name.binding");
    expect(await target()).toHaveValue("g:12");
  });

  it("shows the label of a node in its dialog, and forgets it on Cancel", async () => {
    const ui = testUI({ fixtures: ["controller-node.200"] });
    const open = () => render(NodeHarness, { ui, nodeId: L, tab: "overview" });
    await revisit(
      ui,
      open,
      async () => {
        await fireEvent.click(await screen.findByTestId("node-rename"));
        await type(screen.getByTestId("rename-label"), "Pantry");
      },
      controllerNodeScope(L),
      "unsaved.name.label",
    );
    expect(await screen.findByTestId("rename-label")).toHaveValue("Pantry");
    await fireEvent.click(screen.getByText("common.cancel"));
    expect(ui.unsaved.any()).toBe(false);
  });

  it("shows the fabric's label and a credential", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200"] });
    const open = () => render(Harness, { ui, page: Settings });
    open();
    await type(await field("controller.settings.label"), "Attic");
    await type(await field("controller.settings.passphrase"), "s3cret-phrase");
    cleanup();
    expect(ui.unsaved.names("controller/settings")).toEqual(["unsaved.name.label", "unsaved.name.credential"]);
    open();
    expect(await field("controller.settings.label")).toHaveValue("Attic");
    expect(await field("controller.settings.passphrase")).toHaveValue("s3cret-phrase");
  });

  it("shows a pairing code, which the names never say", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200"] });
    await revisit(ui, () => render(Harness, { ui, page: Commission }), async () => type(await field("controller.commission.code"), "34970112332"), "controller/commission", "unsaved.name.code");
    expect(await field("controller.commission.code")).toHaveValue("34970112332");
  });

  it("does not ask for a code while it is being used, and asks again once that failed", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200"] });
    await ui.controller.loadStatus();
    let fail: (err: Error) => void = () => {};
    ui.client.commission = () => new Promise((_, reject) => (fail = reject));
    render(Harness, { ui, page: Commission });
    await type(await field("controller.commission.code"), "34970112332");
    await fireEvent.click(screen.getByText("controller.commission.start"));
    expect(ui.unsaved.any()).toBe(false);
    cleanup();
    fail(new Error("no device"));
    await waitFor(() => expect(ui.unsaved.any()).toBe(true));
  });

  it("shows an attached code in the dialog of its node", async () => {
    const ui = testUI({ fixtures: ["controller-inventory.200"] });
    await revisit(
      ui,
      () => render(Harness, { ui, page: OnboardingInventory }),
      async () => {
        await fireEvent.click((await screen.findAllByText("controller.inventory.replace"))[0]);
        await type(screen.getByTestId("attach-code"), "3497-011-2332");
      },
      "controller/inventory",
      "unsaved.name.code",
    );
    expect(await screen.findByTestId("attach-code")).toHaveValue("3497-011-2332");
  });

  it("shows the changed attribute value over the value read again", async () => {
    const ui = testUI({ fixtures: ["controller-node.200"] });
    await revisit(ui, () => render(NodeHarness, { ui, nodeId: L, tab: "attributes" }), async () => fillAttribute(ui), controllerNodeScope(L), "unsaved.name.attribute");
    expect(await field("controller.attributes.value")).toHaveValue("42");
    expect(screen.getByTestId("attribute-value")).toHaveTextContent("7");
  });

  it("keeps the ticks without asking, and a changed drawer", async () => {
    const ui = testUI({ fixtures: ["node-exposure-schema.200", "node-exposure.200", "node-status.200"] });
    const open = () => render(Harness, { ui, page: Selection });
    open();
    await fireEvent.click((await screen.findAllByLabelText("node.selection.select_row"))[0]);
    expect(ui.unsaved.any()).toBe(false);
    await fireEvent.click(screen.getByText("Kitchen lamp"));
    expect(ui.unsaved.any()).toBe(false);
    await type(await field("node.selection.name"), "Worktop");
    cleanup();
    expect(ui.unsaved.names(nodeScope())).toEqual(["unsaved.name.label"]);
    open();
    expect(await field("node.selection.name")).toHaveValue("Worktop");
    expect(screen.getByTestId("selected-count")).toHaveTextContent('{"count":1}');
    ui.unsaved.discard();
    await waitFor(() => expect(screen.queryByLabelText("node.selection.name")).toBeNull());
  });

  it("goes on with a link that was being chosen, unless another one is asked for", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-nodes.200", "controller-links-endpoints.200"] });
    const open = (preset = {}) => render(Harness, { ui, page: LinkWizard, pageProps: { preset } });
    open();
    const radio = (await screen.findAllByRole("radio")).find((r) => !(r as HTMLInputElement).disabled)!;
    await fireEvent.click(radio);
    await waitFor(() => expect(ui.unsaved.names()).toEqual(["unsaved.name.link"]));
    await fireEvent.click(screen.getByTestId("link-next"));
    cleanup();
    open();
    expect(await screen.findByTestId("link-back")).toBeInTheDocument();
    cleanup();
    open({ source: { node_id_hex: "00000000000000FF" } });
    await screen.findByTestId("link-wizard");
    await waitFor(() => expect(ui.unsaved.any()).toBe(false));
  });
});

async function fillAttribute(ui: UI) {
  // The image lacks the cluster's attributes: the id is typed, the value is JSON.
  ui.client.controllerClusterDetail = () => Promise.reject(new Error("none"));
  ui.client.clusterModel = (async () => null) as never;
  ui.client.readAttributes = (async () => ({ values: [{ endpoint: 0, cluster_hex: "0x0028", attribute_hex: "0x0005", value: 7 }] })) as never;
  await fireEvent.change(await field("controller.attributes.cluster"), { target: { value: "0x0028" } });
  await type(await field("controller.attributes.attribute"), "0x0005");
  await fireEvent.click(screen.getByText("controller.attributes.read"));
  await type(await field("controller.attributes.value"), "42");
}
