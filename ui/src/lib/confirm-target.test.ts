// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// A question stands for the page that asked it: once that page is gone (a
// switch to another node), a confirmation sends nothing. And a question names
// what it is about by its name and by what the name cannot imitate, its id.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../test/Harness.svelte";
import NodeHarness from "../test/NodeHarness.svelte";
import { body, testUI, type TestUI } from "../test/support";
import type { ConfirmOptions } from "./context";
import type { ControllerNodeList, ControllerNodeSummary, NodeFabricList, NodeSummary } from "./api/client";
import { createTranslator } from "./i18n";
import { withId } from "./kit/utils";
import Nodes from "./pages/controller/Nodes.svelte";
import Inventory from "./pages/controller/OnboardingInventory.svelte";
import Links from "./pages/controller/Links.svelte";
import Settings from "./pages/controller/Settings.svelte";
import Fabrics from "./pages/node/Fabrics.svelte";

afterEach(cleanup);

const A = "0000000000000011";
const B = "0000000000000012";
const en = createTranslator(() => "en");
const tick = () => new Promise((r) => setTimeout(r, 20));

/** A host's dialog that waits: answer() is the user's click. */
function waiting(ui: TestUI) {
  let answer: (ok: boolean) => void = () => {};
  ui.confirmSpy.mockImplementation(() => new Promise<boolean>((r) => (answer = r)));
  return (ok: boolean) => answer(ok);
}
const asked = (ui: TestUI, n = 0) => (ui.confirmSpy.mock.calls[n] as unknown as [ConfirmOptions])[0];
const said = (ui: TestUI, n = 0) => `${asked(ui, n).title} ${asked(ui, n).body ?? ""}`;
const writes = (ui: TestUI) => ui.sent.filter((s) => s.method !== "GET");

describe("a confirmation after the page changed to another node", () => {
  const cases: [string, string[], () => Promise<void>][] = [
    [
      "fabrics",
      ["controller-node-fabrics.200"],
      async () => {
        await fireEvent.click(await screen.findByText("common.remove"));
      },
    ],
    [
      "acl",
      ["controller-node-acl.200"],
      async () => {
        await fireEvent.click(await screen.findByText("common.remove"));
        await fireEvent.click(screen.getByText("common.save"));
      },
    ],
    [
      "icd",
      [],
      async () => {
        await fireEvent.click(await screen.findByText("controller.icd.forget"));
      },
    ],
  ];
  for (const [tab, fixtures, ask] of cases) {
    it(`${tab}: sends nothing, and the question's signal says it is over`, async () => {
      const icd = { status: 200, body: body("controller-node-icd.200") };
      const ui = testUI({
        fixtures: ["controller-node.200", "controller-node.200-icd", ...fixtures],
        answers: { [`GET /controller/nodes/${A}/icd`]: icd, [`GET /controller/nodes/${B}/icd`]: icd },
      });
      const answer = waiting(ui);
      const view = render(NodeHarness, { ui, nodeId: A, tab });
      await ask();
      await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(1));
      expect(asked(ui).signal?.aborted).toBe(false);
      expect(said(ui)).toContain(A);
      await view.rerender({ ui, nodeId: B, tab });
      await tick();
      expect(asked(ui).signal?.aborted).toBe(true);
      answer(true);
      await tick();
      expect(writes(ui)).toEqual([]);
    });
  }

  it("a confirmation on the page that asked still acts", async () => {
    const ui = testUI({ fixtures: ["controller-node.200", "controller-node-fabrics.200"] });
    const answer = waiting(ui);
    render(NodeHarness, { ui, nodeId: A, tab: "fabrics" });
    await fireEvent.click(await screen.findByText("common.remove"));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(1));
    answer(true);
    await waitFor(() => expect(writes(ui).map((s) => s.path)).toEqual([expect.stringContaining(`/controller/nodes/${A}/fabrics/`)]));
  });
});

describe("withId", () => {
  it("sets the name apart, without what turns the reading direction or breaks the line", () => {
    expect(withId("Kitchen", "0x11")).toBe("\u2068Kitchen\u2069 (0x11)");
    expect(withId("a\u202eb\u2069c\nd\u0000", "0x11")).toBe("\u2068abc d\u2069 (0x11)");
    expect(withId("0x11", "0x11")).toBe("0x11");
    expect(withId("", "0x11")).toBe("0x11");
  });
});

describe("questions name their target by name and id", () => {
  it("two nodes with one name", async () => {
    const list = body<ControllerNodeList>("controller-nodes.200");
    const twins: ControllerNodeSummary[] = list.nodes.map((n) => ({ ...n, node_label: "Lamp" }));
    const ui = testUI({ answers: { "GET /controller/nodes": { status: 200, body: { nodes: twins } } }, t: en, confirm: false });
    render(Harness, { ui, page: Nodes });
    await waitFor(() => expect(screen.getAllByText("Lamp").length).toBeGreaterThan(1));
    for (const b of screen.getAllByRole("button", { name: "Remove" })) await fireEvent.click(b);
    const ids = ui.confirmSpy.mock.calls.map((_, i) => /0x([0-9A-F]{16})/.exec(said(ui, i))?.[1]);
    expect([...ids].sort()).toEqual(twins.map((n) => n.node_id_hex).sort());
  });

  it("another administrator's fabric on a node: vendor, index and fabric id beside its label", async () => {
    const list = body<NodeFabricList>("controller-node-fabrics.200");
    const other = list.fabrics.find((f) => !f.own)!;
    const fabrics = list.fabrics.map((f) => (f.own ? f : { ...f, label: "Home" }));
    const ui = testUI({ fixtures: ["controller-node.200"], answers: { [`GET /controller/nodes/${A}/fabrics`]: { status: 200, body: { fabrics } } }, t: en, confirm: false });
    render(NodeHarness, { ui, nodeId: A, tab: "fabrics" });
    await fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
    for (const part of ["Home", other.vendor_name, `index ${other.fabric_index}`, other.fabric_id_hex, "Kitchen", `0x${A}`]) expect(said(ui)).toContain(part);
  });

  it("a fabric of the node here, and removing all of them", async () => {
    const nodes = body<{ nodes: NodeSummary[] }>("nodes.200-registry").nodes.map((n, i) => (i === 0 ? { ...n, label: "Upstairs" } : n));
    const ui = testUI({ fixtures: ["node-fabrics.200", "node-status.200"], answers: { "GET /nodes": { status: 200, body: { nodes } } }, t: en, confirm: false });
    await Promise.all([ui.node.loadStatus(), ui.nodes.load()]);
    render(Harness, { ui, page: Fabrics });
    await fireEvent.click((await screen.findAllByRole("button", { name: "Remove" }))[0]);
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(1));
    const row = ui.node.fabrics.find((f) => said(ui).includes(`index ${f.fabric_index}`))!;
    const here = ui.nodes.list[0];
    for (const part of [row.vendor_name, row.node_id_hex, here.label, `(${here.key})`]) expect(said(ui)).toContain(part);
    await fireEvent.click(screen.getByRole("button", { name: "Remove all pairings" }));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(2));
    for (const part of [here.label, `(${here.key})`]) expect(said(ui, 1)).toContain(part);
  });

  it("a stored onboarding code, in the question and over the dialog", async () => {
    const ui = testUI({ fixtures: ["controller-inventory.200"], t: en, confirm: false });
    render(Harness, { ui, page: Inventory });
    await fireEvent.click((await screen.findAllByRole("button", { name: "Remove code" }))[0]);
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
    expect(said(ui)).toMatch(/0x[0-9A-F]{16}/);
    await fireEvent.click(screen.getAllByRole("button", { name: "Attach code" })[0]);
    expect((await screen.findByTestId("attach-dialog")).textContent).toMatch(/0x[0-9A-F]{16}/);
  });

  it("links, one and several", async () => {
    const ui = testUI({ fixtures: ["controller-links.200", "controller-links-endpoints.200", "controller-nodes.200"], t: en, confirm: false });
    render(Harness, { ui, page: Links });
    const unknown = (await screen.findAllByTestId("link")).find((c) => c.textContent?.includes("Target unknown"))!;
    await fireEvent.click(within(unknown).getByRole("button", { name: /^Remove: / }));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(1));
    expect(said(ui)).toContain("0x0000000000000099");
    const boxes = screen.getAllByRole("checkbox");
    for (const b of boxes) await fireEvent.click(b);
    await fireEvent.click(screen.getByRole("button", { name: /^Remove selected/ }));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(2));
    expect(said(ui, 1).match(/0x[0-9A-F]{16}/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it("a stored credential", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200"], t: en, confirm: false });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Settings });
    await fireEvent.click((await screen.findAllByRole("button", { name: "Remove" }))[0]);
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalled());
    expect(ui.controller.credentials.some((c) => said(ui).includes(c.name) && said(ui).includes(c.id))).toBe(true);
  });
});

describe("a photograph read for one node", () => {
  it("does not fill the dialog opened for another meanwhile", async () => {
    let answer: (text: string | null) => void = () => {};
    vi.doMock("./scan", () => ({ decodeImage: () => new Promise((r) => (answer = r)) }));
    try {
      const ui = testUI({ fixtures: ["controller-inventory.200"] });
      render(Harness, { ui, page: Inventory });
      const attach = await screen.findAllByText("controller.inventory.attach");
      await fireEvent.click(attach[0]);
      const input = (await screen.findByTestId("attach-photo")) as HTMLInputElement;
      Object.defineProperty(input, "files", { value: [new File(["x"], "a.png")], configurable: true });
      await fireEvent.change(input);
      await tick();
      await fireEvent.click(attach[1]);
      answer("MT:Y.K9042C00KA0648G00");
      await tick();
      expect((screen.getByTestId("attach-code") as HTMLInputElement).value).toBe("");
      expect(screen.queryByTestId("photo-none")).toBeNull();
      // The dialog open now reads its own photograph.
      const own = screen.getByTestId("attach-photo") as HTMLInputElement;
      expect(own).not.toBeDisabled();
      Object.defineProperty(own, "files", { value: [new File(["y"], "b.png")], configurable: true });
      await fireEvent.change(own);
      await tick();
      answer("MT:Y.K9042C00KA0648G00");
      await waitFor(() => expect((screen.getByTestId("attach-code") as HTMLInputElement).value).toBe("MT:Y.K9042C00KA0648G00"));
    } finally {
      vi.doUnmock("./scan");
    }
  });
});
