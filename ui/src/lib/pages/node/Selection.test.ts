// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// Ported from openccu-loom assets/ui/src/routes/matter/MatterExposureList.test.ts
// at b40b289a, made generic over the provider's schema, plus the preview
// before apply.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, testUI, uncaught } from "../../../test/support";
import type { ExposureSchema, ItemList } from "../../api/client";
import Selection from "./Selection.svelte";
import { createNodeStore } from "../../store.svelte";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const BASE = ["node-exposure-schema.200", "node-exposure.200", "node-status.200"];

function renderSel(opts: Parameters<typeof testUI>[0] = {}) {
  const ui = testUI({ ...opts, fixtures: [...BASE, ...(opts.fixtures ?? [])] });
  render(Harness, { ui, page: Selection });
  return ui;
}

describe("Selection — grouping", () => {
  it("prints each group once as a header, not per row", async () => {
    const { container } = render(Harness, { ui: testUI({ fixtures: BASE }), page: Selection });
    await screen.findByText("Kitchen lamp");
    const headers = [...container.querySelectorAll("tbody th")].map((th) => th.textContent?.trim().split(/\s+/)[0]);
    expect(headers).toEqual(["Kitchen", "Hall"]);
  });

  it("does not group when the schema says so", async () => {
    const schema = body<ExposureSchema>("node-exposure-schema.200");
    schema.groups = false;
    const ui = testUI({ fixtures: BASE, answers: { "GET /node/exposure/schema": { status: 200, body: schema } } });
    const { container } = render(Harness, { ui, page: Selection });
    await screen.findByText("Kitchen lamp");
    expect(container.querySelectorAll("tbody")).toHaveLength(1);
  });

  it("renders one select checkbox per item and the host's columns", async () => {
    renderSel();
    await screen.findByText("Kitchen lamp");
    // Two of the three fixture items; the unmappable one is hidden by default.
    expect(screen.getAllByLabelText("node.selection.select_row")).toHaveLength(2);
    expect(screen.getByRole("columnheader", { name: /Room/ })).toBeInTheDocument();
  });
});

describe("Selection — status icons and legend", () => {
  it("shows the legend with the four state labels and an SVG icon per row", async () => {
    const { container } = render(Harness, { ui: testUI({ fixtures: BASE }), page: Selection });
    await screen.findByText("Kitchen lamp");
    for (const s of ["exposed", "partial", "available", "unmappable"]) expect(screen.getAllByText(`node.selection.state_${s}`).length).toBeGreaterThan(0);
    // Two rows: the unmappable "Hall remote" is hidden by default.
    expect(container.querySelectorAll("tbody td[data-label='node.selection.col_state'] svg")).toHaveLength(2);
  });

  it("hides items that cannot be mapped until the toggle shows them", async () => {
    renderSel();
    await screen.findByText("Kitchen lamp");
    expect(screen.queryByText("Hall remote")).toBeNull();
    const toggle = screen.getByRole("checkbox", { name: /show_unmappable/ });
    expect(toggle).not.toBeChecked();
    await fireEvent.click(toggle);
    await screen.findByText("Hall remote");
    expect(screen.getAllByLabelText("node.selection.select_row")).toHaveLength(3);
  });

  it("gives an unmappable item's checkbox a disabled state and a reason", async () => {
    renderSel();
    await screen.findByText("Kitchen lamp");
    await fireEvent.click(screen.getByRole("checkbox", { name: /show_unmappable/ }));
    await screen.findByText("Hall remote");
    const boxes = screen.getAllByLabelText("node.selection.select_row");
    const disabled = boxes.filter((b) => (b as HTMLInputElement).disabled);
    expect(disabled).toHaveLength(1);
    expect(disabled[0]).toHaveAttribute("title", "node.selection.unmappable_checkbox_title");
  });
});

describe("Selection — empty, search and filters", () => {
  it("changes every ticked row, also one the search hides, and says how many", async () => {
    const ui = renderSel();
    await screen.findByText("Kitchen lamp");
    for (const b of screen.getAllByLabelText("node.selection.select_row").slice(0, 2)) await fireEvent.click(b);
    expect(screen.getByTestId("selected-count")).toHaveTextContent('node.selection.selected:{"count":2}');
    await fireEvent.input(screen.getByPlaceholderText("node.selection.search_placeholder"), { target: { value: "Hall" } });
    expect(screen.getByTestId("selected-count")).toHaveTextContent('node.selection.selected_hidden:{"count":2,"hidden":1}');
    await fireEvent.click(screen.getByText("node.selection.bulk_expose"));
    // The lamp, which the search hides, was off; the sensor was on already.
    expect([...ui.node.pending.keys()]).toEqual([ui.node.items[0].key]);
    expect(screen.queryByTestId("selected-count")).toBeNull();
  });

  it("shows the empty state when there are no items", async () => {
    renderSel({ answers: { "GET /node/exposure": { status: 200, body: { items: [] } } } });
    expect(await screen.findByText("node.selection.empty")).toBeInTheDocument();
  });

  it("filters by the search box over name, group and values", async () => {
    renderSel();
    await screen.findByText("Kitchen lamp");
    await fireEvent.click(screen.getByRole("checkbox", { name: /show_unmappable/ }));
    await screen.findByText("Hall remote");
    await fireEvent.input(screen.getByPlaceholderText("node.selection.search_placeholder"), { target: { value: "remote" } });
    await waitFor(() => expect(screen.queryByText("Kitchen lamp")).toBeNull());
    expect(screen.getByText("Hall remote")).toBeInTheDocument();
  });

  it("offers the schema's filters and a value filter per filterable column", async () => {
    renderSel();
    await screen.findByText("Kitchen lamp");
    const kind = screen.getByLabelText("Kind");
    await fireEvent.change(kind, { target: { value: "sensor" } });
    await waitFor(() => expect(screen.queryByText("Kitchen lamp")).toBeNull());
    expect(screen.getByText("Hall sensor")).toBeInTheDocument();
    const room = screen.getByLabelText("Room");
    expect(within(room).getAllByRole("option").map((o) => o.textContent)).toEqual(["Room: node.selection.filter_all", "Hall", "Kitchen"]);
  });

  it("shows a list-valued column as chips and filters it by membership", async () => {
    const { container } = render(Harness, { ui: testUI({ fixtures: BASE }), page: Selection });
    await screen.findByText("Kitchen lamp");
    const cells = [...container.querySelectorAll("tbody td[data-label='Labels']")];
    // Two rows: the unmappable "Hall remote" (no labels) is hidden by default.
    expect(cells.map((c) => [...c.querySelectorAll("span span")].map((s) => s.textContent?.trim()))).toEqual([["Evening", "Ceiling"], ["Evening", "Living, dining"]]);
    const labels = screen.getByLabelText("Labels");
    expect(within(labels).getAllByRole("option").map((o) => o.textContent)).toEqual(["Labels: node.selection.filter_all", "Ceiling", "Evening", "Living, dining"]);
    await fireEvent.change(labels, { target: { value: "Evening" } });
    await waitFor(() => expect(screen.queryByText("Hall remote")).toBeNull());
    expect(screen.getByText("Kitchen lamp")).toBeInTheDocument();
    expect(screen.getByText("Hall sensor")).toBeInTheDocument();
  });

  it("keeps a listed value with a comma one chip and one filter option (issue #10)", async () => {
    const { container } = render(Harness, { ui: testUI({ fixtures: BASE }), page: Selection });
    await screen.findByText("Kitchen lamp");
    const chips = [...container.querySelectorAll("tbody td[data-label='Labels'] span span")].map((s) => s.textContent?.trim());
    expect(chips).toContain("Living, dining");
    expect(chips).not.toContain("Living");
    expect(chips).not.toContain("dining");
    await fireEvent.change(screen.getByLabelText("Labels"), { target: { value: "Living, dining" } });
    await waitFor(() => expect(screen.queryByText("Kitchen lamp")).toBeNull());
    expect(screen.getByText("Hall sensor")).toBeInTheDocument();
    expect(screen.queryByText("Hall remote")).toBeNull();
  });

  it("matches a host filter marked multi by membership, an unmarked one by equality", async () => {
    const schema = body<ExposureSchema>("node-exposure-schema.200");
    schema.filters = [{ field: "labels", label: "Tag", multi: true, options: [{ value: "Ceiling", label: "Ceiling" }] }];
    renderSel({ answers: { "GET /node/exposure/schema": { status: 200, body: schema } } });
    await screen.findByText("Kitchen lamp");
    await fireEvent.change(screen.getByLabelText("Tag"), { target: { value: "Ceiling" } });
    await waitFor(() => expect(screen.queryByText("Hall sensor")).toBeNull());
    expect(screen.getByText("Kitchen lamp")).toBeInTheDocument();
    cleanup();
    schema.filters[0].multi = false;
    renderSel({ answers: { "GET /node/exposure/schema": { status: 200, body: schema } } });
    await screen.findByText("Kitchen lamp");
    await fireEvent.change(screen.getByLabelText("Tag"), { target: { value: "Ceiling" } });
    expect(await screen.findByText("node.selection.empty")).toBeInTheDocument();
  });

  it("shows the host's warnings collapsed above the list", async () => {
    renderSel({ fixtures: ["node-status.200"] });
    const box = await screen.findByTestId("host-warnings");
    expect(box.tagName).toBe("DETAILS");
    expect((box as HTMLDetailsElement).open).toBe(false);
    expect(box).toHaveTextContent('node.warnings.summary:{"count":2}');
    expect(within(box).getByText("rule_unused")).toBeInTheDocument();
  });

  it("says so when the host serves no selection", async () => {
    const ui = testUI({ fixtures: ["node-exposure-schema.503", "node-exposure.200"] });
    render(Harness, { ui, page: Selection });
    expect(await screen.findByText(/common\.error/)).toBeInTheDocument();
    const off = testUI({ fixtures: ["node-status.200-disabled"] });
    await off.node.loadStatus();
    cleanup();
    render(Harness, { ui: off, page: Selection });
    expect(await screen.findByText("node.selection.unavailable")).toBeInTheDocument();
    expect(off.sent.some((s) => s.path.endsWith("/exposure"))).toBe(false);
  });
});

describe("Selection — changes, preview, apply", () => {
  it("collects a bulk change, previews the verdicts, and applies only on Apply", async () => {
    const preview = body<ItemList>("node-exposure-preview.200");
    const ui = renderSel({ fixtures: ["node-exposure-apply.200"], answers: { "POST /node/exposure/preview": { status: 200, body: preview } } });
    await screen.findByText("Kitchen lamp");
    const boxes = screen.getAllByLabelText("node.selection.select_row");
    await fireEvent.click(boxes[0]);
    await fireEvent.click(screen.getByText("node.selection.bulk_expose"));
    expect(await screen.findByTestId("save-bar")).toHaveTextContent('node.selection.pending:{"count":1}');
    expect(screen.getByText("common.modified")).toBeInTheDocument();

    await fireEvent.click(screen.getByText("node.selection.preview"));
    const panel = await screen.findByTestId("preview");
    expect(ui.sent.find((s) => s.path.endsWith("/preview"))?.body).toMatchObject({ items: [{ key: "lamp-1", enabled: true }] });
    expect(ui.sent.some((s) => s.method === "PUT")).toBe(false);
    expect(within(panel).getByText(preview.items[0].name)).toBeInTheDocument();

    await fireEvent.click(within(panel).getByText("node.selection.apply"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith('node.selection.saved_toast:{"count":2}'));
    expect(ui.sent.find((s) => s.method === "PUT")?.body).toMatchObject({ items: [{ key: "lamp-1", enabled: true }] });
  });

  it("marks a verdict that the change moves", async () => {
    const preview = body<ItemList>("node-exposure-preview.200");
    preview.items[0].verdict.state = "mappable";
    renderSel({ answers: { "POST /node/exposure/preview": { status: 200, body: preview } } });
    await screen.findByText("Hall sensor");
    await fireEvent.click(screen.getAllByLabelText("node.selection.select_row")[1]);
    await fireEvent.click(screen.getByText("node.selection.bulk_hide"));
    await fireEvent.click(await screen.findByText("node.selection.preview"));
    expect(await screen.findByText("node.selection.preview_changed")).toBeInTheDocument();
  });

  it("renames through the drawer and discards on request", async () => {
    const ui = renderSel();
    await fireEvent.click(await screen.findByText("Kitchen lamp"));
    const name = await screen.findByLabelText("node.selection.name");
    await fireEvent.input(name, { target: { value: "Pantry lamp" } });
    await fireEvent.click(screen.getByText("common.save"));
    expect(await screen.findByText("Pantry lamp")).toBeInTheDocument();
    expect(ui.node.pending.get("lamp-1")).toMatchObject({ key: "lamp-1", enabled: false, name: "Pantry lamp" });
    await fireEvent.click(screen.getByText("node.selection.discard"));
    expect(await screen.findByText("Kitchen lamp")).toBeInTheDocument();
    expect(ui.node.hasDirty).toBe(false);
  });

  it("shows the host's reason when it serves no selection", async () => {
    const ui = testUI({ fixtures: ["nodes-status.200"] });
    const second = ui.client.forNode("second");
    const scoped = { ...ui, client: second, node: createNodeStore(second, { t: ui.t, toast: ui.toast, subscribe: () => () => {} }) };
    await scoped.node.loadStatus();
    render(Harness, { ui: scoped, page: Selection });
    expect(await screen.findByText("node.selection.unavailable")).toBeInTheDocument();
    expect(screen.getByTestId("exposure-reason")).toHaveTextContent("This host builds its endpoints without a selection.");
    expect(ui.sent.some((r) => r.path.includes("/exposure"))).toBe(false);
  });
});

describe("Selection — admin rights", () => {
  it("shows the admin notice and no selection, bulk or save control without admin rights (0.10.0)", async () => {
    const st = body<Record<string, unknown>>("node-status.200");
    renderSel({ answers: { "GET /node/status": { status: 200, body: { ...st, admin: false, csrf_token: undefined } } } });
    expect(await screen.findByTestId("denied")).toHaveAttribute("data-code", "forbidden");
    expect(screen.queryAllByRole("row")).toHaveLength(0);
    await waitFor(() => expect(screen.queryByText("node.selection.select_all")).toBeNull());
    expect(screen.queryAllByLabelText("node.selection.select_row")).toHaveLength(0);
    expect(screen.queryByTestId("save-bar")).toBeNull();
  });
});

describe("Selection — preview and drawer", () => {
  it("drops the preview when the pending set changes after it", async () => {
    const preview = body<ItemList>("node-exposure-preview.200");
    renderSel({ answers: { "POST /node/exposure/preview": { status: 200, body: preview } } });
    await screen.findByText("Kitchen lamp");
    await fireEvent.click(screen.getAllByLabelText("node.selection.select_row")[0]);
    await fireEvent.click(screen.getByText("node.selection.bulk_expose"));
    await fireEvent.click(screen.getByText("node.selection.preview"));
    await screen.findByTestId("preview");
    await fireEvent.click(screen.getAllByLabelText("node.selection.select_row")[1]);
    await fireEvent.click(screen.getByText("node.selection.bulk_hide"));
    await waitFor(() => expect(screen.queryByTestId("preview")).toBeNull());
  });

  it("opens the drawer as a dialog with focus inside, closes on Escape and returns focus", async () => {
    renderSel();
    const opener = (await screen.findByText("Kitchen lamp")).closest("button")!;
    opener.focus();
    await fireEvent.click(opener);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const name = screen.getByLabelText("node.selection.name");
    await waitFor(() => expect(document.activeElement).toBe(name));
    await fireEvent.keyDown(name, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

describe("a host schema naming one column twice", () => {
  it("does not take the selection page down; the first column of the key stands", async () => {
    const schema = body<{ columns: Record<string, unknown>[] }>("node-exposure-schema.200");
    schema.columns.push({ ...schema.columns[0], label: "Second" });
    const ui = testUI({ fixtures: ["node-status.200", "node-exposure.200"], answers: { "GET /node/exposure/schema": { status: 200, body: schema } } });
    const u = uncaught();
    render(Harness, { ui, page: Selection });
    await new Promise((r) => setTimeout(r, 300));
    u.stop();
    expect(u.errors).toEqual([]);
    expect(screen.queryAllByText("Second")).toEqual([]);
  });
});

describe("Selection — Apply writes what a preview showed", () => {
  const PREVIEW = { status: 200, body: { items: body<ItemList>("node-exposure.200").items.slice(0, 1) } };
  /** The page with one change marked and the POST or PUT held until release(). */
  async function held(method: "POST" | "PUT") {
    const ui = renderSel({ answers: { "POST /node/exposure/preview": PREVIEW, "PUT /node/exposure": { status: 200, body: { applied: 1 } } } });
    await screen.findByText("Kitchen lamp");
    let release = () => {};
    const key = method === "POST" ? "previewExposure" : "applyExposureResult";
    const real = ui.client[key] as (u: never) => Promise<never>;
    const sent: unknown[] = [];
    ui.client[key] = (async (u: never) => {
      sent.push(u);
      await new Promise<void>((r) => (release = r));
      return real(u);
    }) as never;
    ui.node.markDirty(ui.node.items[0], { name: "one" });
    return { ui, sent, release: () => release() };
  }
  const settle = () => new Promise((r) => setTimeout(r, 20));

  it("drops a preview's answer that a change overtook", async () => {
    const { ui, release } = await held("POST");
    await fireEvent.click(await screen.findByText("node.selection.preview"));
    ui.node.markDirty(ui.node.items[1], { name: "two" });
    release();
    await settle();
    expect(screen.queryByTestId("preview")).toBeNull();
    await fireEvent.click(screen.getByText("node.selection.preview"));
    await settle();
    release();
    expect(await screen.findByTestId("preview")).toBeInTheDocument();
  });

  it("takes no change while it writes", async () => {
    const { ui, release } = await held("PUT");
    await fireEvent.click(await screen.findByText("node.selection.preview"));
    await fireEvent.click(await screen.findByText("node.selection.apply"));
    await settle();
    expect(screen.getByText("node.selection.discard").closest("button")).toBeDisabled();
    expect(screen.getByText("node.selection.back").closest("button")).toBeDisabled();
    expect(screen.getByRole("button", { name: /^(Kitchen lamp|one)/ })).toBeDisabled();
    for (const box of screen.getAllByLabelText("node.selection.select_row")) expect(box).toBeDisabled();
    release();
    await waitFor(() => expect(ui.node.hasDirty).toBe(false));
  });

  it("takes none on a page opened again while it still writes either", async () => {
    const ui = testUI({ fixtures: ["node-exposure-schema.200", "node-exposure.200", "node-status.200"] });
    const first = render(Harness, { ui, page: Selection });
    await screen.findByText("Kitchen lamp");
    let answer: (r: { applied: number }) => void = () => {};
    ui.client.applyExposureResult = (() => new Promise((r) => (answer = r as typeof answer))) as never;
    ui.node.markDirty(ui.node.items[0], { name: "one" });
    const saving = ui.node.saveBulk();
    first.unmount();
    render(Harness, { ui, page: Selection });
    const row = () => screen.getByRole("button", { name: /^(Kitchen lamp|one)/ });
    await screen.findByText("Hall sensor");
    await waitFor(() => expect(row()).toBeDisabled());
    answer({ applied: 1 });
    await saving;
    await waitFor(() => expect(row()).toBeEnabled());
  });
});

describe("Selection — changes that cannot be applied as they are", () => {
  const list = (change: (l: ItemList) => void) => {
    const l = body<ItemList>("node-exposure.200");
    change(l);
    return { status: 200, body: l };
  };

  it("lists one of an item that is gone or no longer mappable, and takes it out alone", async () => {
    const ui = renderSel();
    await screen.findByText("Kitchen lamp");
    ui.node.markDirty(ui.node.items[0], { enabled: true });
    ui.node.markDirty(ui.node.items[1], { enabled: false });
    ui.answer(
      "GET /node/exposure",
      list((l) => {
        l.items = l.items.slice(1);
        l.items[0].verdict.state = "unmappable";
      }),
    );
    await ui.node.loadExposure();
    const card = await screen.findByTestId("selection-stranded");
    expect(card).toHaveTextContent("Kitchen lamp node.selection.gone");
    expect(card).toHaveTextContent("Hall sensor node.selection.unmappable");
    await fireEvent.click(within(card).getByRole("button", { name: /take_out_label.*Kitchen lamp/ }));
    await waitFor(() => expect(card).not.toHaveTextContent("Kitchen lamp"));
    expect([...ui.node.pending.keys()]).toEqual(["sensor-2"]);
  });

  it("takes one row's change back and keeps the others", async () => {
    const ui = renderSel();
    await screen.findByText("Kitchen lamp");
    ui.node.markDirty(ui.node.items[0], { enabled: true });
    ui.node.markDirty(ui.node.items[1], { enabled: false });
    await fireEvent.click(await screen.findByRole("button", { name: /take_out_label.*Kitchen lamp/ }));
    await waitFor(() => expect([...ui.node.pending.keys()]).toEqual(["sensor-2"]));
  });

  it("names what somebody else changed meanwhile, and previews anew", async () => {
    const now = body<ItemList>("node-exposure.200").items[0];
    now.name = "Renamed elsewhere";
    const ui = renderSel({
      answers: {
        "GET /node/exposure": list((l) => Object.assign(l, { conditional: true })),
        "POST /node/exposure/preview": { status: 200, body: { items: [now] } },
        "PUT /node/exposure": { status: 409, body: { code: "conflict", title: "changed", status: 409, type: "x", items: [now] } },
      },
    });
    await screen.findByText("Kitchen lamp");
    ui.node.markDirty(ui.node.items[0], { enabled: true });
    await fireEvent.click(await screen.findByText("node.selection.preview"));
    await fireEvent.click(await screen.findByText("node.selection.apply"));
    await waitFor(() => expect(screen.queryByTestId("preview")).toBeNull());
    expect(screen.getByTestId("selection-conflict")).toHaveTextContent("Renamed elsewhere");
    expect(ui.node.hasDirty).toBe(true);
  });
});
