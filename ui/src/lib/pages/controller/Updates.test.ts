// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The controller's Updates page (contract 0.19.0) on the controller-nodes, -updates, -updates-check
// and -updates-images fixtures: one row per node with its version, its queue entry and the update
// the controller found and keeps (contract 0.21.0, issue #115), "Check all" reloading that state,
// the per-node errors, the consent while no entry is queued, the found updates on a remount without
// a check, the withdrawn event, the reload of the node list on a done update, the stored images
// while the capability says so, and the notices without admin rights and without an OTA provider.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, testUI } from "../../../test/support";
import { NoAnswerError, type ControllerStatus } from "../../api/client";
import Updates from "./Updates.svelte";

afterEach(cleanup);

const L = "0000000000000011";
const S = "0000000000000012";
const FLEET = ["controller-nodes.200", "controller-updates.200"];
const EMPTY_QUEUE = { "GET /controller/updates": { status: 200, body: { available: true, queue: [], available_updates: [] } } };
// The light's update as the controller keeps it (0.21.0).
const FOUND_L = { node_id_hex: L, vendor_id: 65521, product_id: 32769, software_version: 2, software_version_string: "1.1.0", node_software_version: 1, checked_at: "2026-10-20T08:00:00Z" };
const row = (name: string) => screen.getByText(name).closest("tr")!;
const calls = (ui: ReturnType<typeof testUI>, method: string, path: string) => ui.sent.filter((x) => x.method === method && x.path === `/api/v1${path}`);

function statusWith(caps: Partial<ControllerStatus["capabilities"]>) {
  const s = body<ControllerStatus>("controller-status.200");
  return { status: 200, body: { ...s, capabilities: { ...s.capabilities, ...caps } } };
}

describe("Controller Updates — the nodes", () => {
  it("lists every node with its version, its queue entry and the update the controller found (0.21.0)", async () => {
    const ui = testUI({ fixtures: FLEET });
    render(Harness, { ui, page: Updates });
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    await waitFor(() => expect(within(row("Kitchen")).getByText("controller.updates.status.queued")).toBeInTheDocument());
    expect(within(row("Kitchen")).getByText("1.0.0")).toBeInTheDocument();
    expect(within(row("Contact Sensor")).getByText("2.3")).toBeInTheDocument();
    expect(within(row("Kitchen")).getByText("0x" + L)).toBeInTheDocument();
    // The found updates are the server's, shown without a check.
    expect(within(row("Kitchen")).getByTestId("updates-row-found")).toHaveTextContent("1.1.0");
    expect(within(row("Kitchen")).getByText(/^controller\.updates\.found_at:.*"version":1/)).toBeInTheDocument();
    expect(within(row("Contact Sensor")).getByTestId("updates-row-found")).toHaveTextContent("2.4");
    // The sensor's product's later check failed: the controller keeps it beside the update.
    expect(within(row("Contact Sensor")).getByTestId("updates-row-error").textContent).toContain("the ledger did not answer");
    // The consent where no entry is queued.
    expect(within(row("Kitchen")).queryByText(/^controller\.updates\.consent/)).toBeNull();
    expect(within(row("Contact Sensor")).getByText(/^controller\.updates\.consent/)).toBeInTheDocument();
    expect(calls(ui, "POST", "/controller/updates/check")).toHaveLength(0);
  });

  it("says None for a node the controller keeps no update for", async () => {
    const ui = testUI({ fixtures: FLEET, answers: EMPTY_QUEUE });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    await waitFor(() => expect(screen.getAllByText("controller.updates.no_update")).toHaveLength(3));
    expect(screen.queryByText(/^controller\.updates\.consent/)).toBeNull();
  });

  it("checks all nodes, then shows the server's state the check moved", async () => {
    const ui = testUI({ fixtures: [...FLEET, "controller-updates-check.200"], answers: EMPTY_QUEUE });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    await waitFor(() => expect(screen.getAllByText("controller.updates.no_update")).toHaveLength(3));
    const before = calls(ui, "GET", "/controller/updates").length;
    ui.answer("GET /controller/updates", { status: 200, body: { available: true, queue: [], available_updates: [FOUND_L] } });
    await fireEvent.click(screen.getByText("controller.updates.check_all"));
    await waitFor(() => expect(within(row("Kitchen")).getByTestId("updates-row-found")).toHaveTextContent("1.1.0"));
    expect(calls(ui, "GET", "/controller/updates").length).toBe(before + 1);
    expect(within(row("Contact Sensor")).getByText("controller.updates.no_update")).toBeInTheDocument();
    expect(within(row("Kitchen")).getByText(/^controller\.updates\.consent/)).toBeInTheDocument();
    expect(ui.toastSpy.info).not.toHaveBeenCalled();
  });

  it("consents to a found update, then reloads the queue", async () => {
    const ui = testUI({ fixtures: [...FLEET, "controller-updates-consent.204"], answers: { "GET /controller/updates": { status: 200, body: { available: true, queue: [], available_updates: [FOUND_L] } } } });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    const button = await within(row("Kitchen")).findByText(/^controller\.updates\.consent/);
    const before = calls(ui, "GET", "/controller/updates").length;
    ui.answer("GET /controller/updates", {
      status: 200,
      body: { available: true, queue: [{ node_id_hex: L, vendor_id: 65521, product_id: 32769, target_software_version: 2, status: "queued" }], available_updates: [FOUND_L] },
    });
    await fireEvent.click(button);
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.updates.consented"));
    const sent = calls(ui, "POST", "/controller/updates/consent");
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ node_id_hex: L, vendor_id: 65521, product_id: 32769, target_software_version: 2 });
    expect(calls(ui, "GET", "/controller/updates").length).toBe(before + 1);
    // The update is queued now: no second consent.
    await waitFor(() => expect(within(row("Kitchen")).queryByText(/^controller\.updates\.consent/)).toBeNull());
  });

  it("shows the check's error for a node without a found update; the others keep theirs", async () => {
    const ui = testUI({
      fixtures: FLEET,
      answers: {
        "GET /controller/updates": { status: 200, body: { available: true, queue: [], available_updates: [FOUND_L] } },
        "POST /controller/updates/check": {
          status: 200,
          body: { updates: [{ node_id_hex: L, vendor_id: 65521, product_id: 32769, software_version: 2, software_version_string: "1.1.0" }], errors: [{ node_id_hex: S, error: "no answer" }] },
        },
      },
    });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    await fireEvent.click(screen.getByText("controller.updates.check_all"));
    const err = await within(row("Contact Sensor")).findByTestId("updates-row-error");
    expect(err.textContent).toContain("no answer");
    expect(within(row("Kitchen")).getByText(/^controller\.updates\.consent/)).toBeInTheDocument();
    expect(within(row("Kitchen")).queryByTestId("updates-row-error")).toBeNull();
  });

  it("says so in a toast when no node has an update", async () => {
    const ui = testUI({ fixtures: FLEET, answers: { ...EMPTY_QUEUE, "POST /controller/updates/check": { status: 200, body: { updates: [] } } } });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    await fireEvent.click(screen.getByText("controller.updates.check_all"));
    await waitFor(() => expect(ui.toastSpy.info).toHaveBeenCalledWith("controller.updates.none_available"));
  });

  it("shows the server's found updates when the page is opened again, without a check", async () => {
    const ui = testUI({ fixtures: FLEET });
    render(Harness, { ui, page: Updates });
    await within(await screen.findByText("Kitchen").then((e) => e.closest("tr")!)).findByTestId("updates-row-found");
    cleanup();
    render(Harness, { ui, page: Updates });
    expect(await within(await screen.findByText("Contact Sensor").then((e) => e.closest("tr")!)).findByText(/^controller\.updates\.consent/)).toBeInTheDocument();
    expect(calls(ui, "GET", "/controller/updates")).toHaveLength(2);
    expect(calls(ui, "POST", "/controller/updates/check")).toHaveLength(0);
  });

  it("drops a withdrawn update on the event (0.21.0)", async () => {
    const ui = testUI({ fixtures: FLEET });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Contact Sensor");
    await within(row("Contact Sensor")).findByTestId("updates-row-found");
    ui.answer("GET /controller/updates", { status: 200, body: { available: true, queue: [], available_updates: [FOUND_L] } });
    ui.controller.applyEvent({ type: "update", data: { node_id_hex: S, update_kind: "withdrawn", update_version: 5 } });
    await waitFor(() => expect(within(row("Contact Sensor")).getByText("controller.updates.no_update")).toBeInTheDocument());
    expect(within(row("Contact Sensor")).queryByTestId("updates-row-error")).toBeNull();
    expect(within(row("Kitchen")).getByTestId("updates-row-found")).toHaveTextContent("1.1.0");
  });

  it("shows the transfer's progress from the queue", async () => {
    const ui = testUI({
      fixtures: ["controller-nodes.200"],
      answers: {
        "GET /controller/updates": {
          status: 200,
          body: { available: true, queue: [{ node_id_hex: L, vendor_id: 65521, product_id: 32769, target_software_version: 2, status: "in_progress", transferred: 256, length: 1024 }] },
        },
      },
    });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    expect(await within(row("Kitchen")).findByTestId("updates-row-progress")).toHaveTextContent("25%");
  });

  it("moves the progress live on transfer_progress without reloading the queue (0.20.0)", async () => {
    const ui = testUI({
      fixtures: ["controller-nodes.200"],
      answers: {
        "GET /controller/updates": {
          status: 200,
          body: { available: true, queue: [{ node_id_hex: L, vendor_id: 65521, product_id: 32769, target_software_version: 2, status: "in_progress", transferred: 256, length: 1024 }] },
        },
      },
    });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    expect(await within(row("Kitchen")).findByTestId("updates-row-progress")).toHaveTextContent("25%");
    const before = calls(ui, "GET", "/controller/updates").length;
    ui.controller.applyEvent({ type: "update", data: { node_id_hex: L, update_kind: "transfer_progress", update_version: 2, update_transferred: 768, update_length: 1024 } });
    await waitFor(() => expect(within(row("Kitchen")).getByTestId("updates-row-progress")).toHaveTextContent("75%"));
    // A retry counts from 0 again; a missing length keeps the entry's.
    ui.controller.applyEvent({ type: "update", data: { node_id_hex: L, update_kind: "transfer_progress", update_version: 2, update_transferred: 0 } });
    await waitFor(() => expect(within(row("Kitchen")).getByTestId("updates-row-progress")).toHaveTextContent("0%"));
    expect(calls(ui, "GET", "/controller/updates")).toHaveLength(before);
  });

  it("reloads the node list on a done update", async () => {
    const ui = testUI({ fixtures: FLEET });
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    const before = calls(ui, "GET", "/controller/nodes").length;
    ui.controller.applyEvent({ type: "update", data: { node_id_hex: L, update_kind: "done", update_version: 2 } });
    await waitFor(() => expect(calls(ui, "GET", "/controller/nodes").length).toBe(before + 1));
  });

  it("shows the empty state when the controller runs no OTA provider", async () => {
    const ui = testUI({ fixtures: ["controller-nodes.200"], answers: { "GET /controller/updates": { status: 200, body: { available: false, queue: [] } } } });
    render(Harness, { ui, page: Updates });
    expect(await screen.findByText("controller.updates.unavailable")).toBeInTheDocument();
  });

  it("shows the notice and asks no route without admin rights", async () => {
    const ui = testUI({ answers: { "GET /controller/status": { status: 200, body: { enabled: true, admin: false, capabilities: body<ControllerStatus>("controller-status.200").capabilities } } } });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Updates });
    expect(await screen.findByTestId("denied")).toBeInTheDocument();
    expect(ui.sent.filter((x) => !x.path.endsWith("/controller/status"))).toHaveLength(0);
  });
});

describe("Controller Updates — the stored images", () => {
  it("lists the images by vendor, product and version descending, with mode, size and range", async () => {
    const ui = testUI({ fixtures: [...FLEET, "controller-status.200", "controller-updates-images.200"] });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Updates });
    const section = await screen.findByTestId("controller-update-images");
    await within(section).findByText("controller.updates.mode.prod");
    const rows = within(section).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByText(/^(1\.1\.0|1\.0\.0|2\.4)$/)[0].textContent)).toEqual(["1.1.0", "1.0.0", "2.4"]);
    expect(within(rows[0]).getByText("0xFFF1 / 0x8001")).toBeInTheDocument();
    expect(within(rows[0]).getByText("1.5 MiB")).toBeInTheDocument();
    expect(within(rows[0]).getByText('controller.updates.range:{"min":1,"max":1}')).toBeInTheDocument();
    expect(within(rows[1]).getByText("controller.updates.mode.local")).toBeInTheDocument();
    expect(within(rows[1]).getByText("1.0 KiB")).toBeInTheDocument();
    expect(within(rows[2]).getByText("controller.updates.range_any")).toBeInTheDocument();
    // Read-only: no button in the rows; the refresh beside the sort headers.
    expect(rows.flatMap((r) => within(r).queryAllByRole("button"))).toHaveLength(0);
    expect(within(section).getAllByRole("button").filter((b) => !b.closest("thead")).map((b) => b.textContent?.trim())).toEqual(["common.refresh"]);
  });

  it("refreshes the list", async () => {
    const ui = testUI({ fixtures: [...FLEET, "controller-status.200", "controller-updates-images.200"] });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Updates });
    const section = await screen.findByTestId("controller-update-images");
    await within(section).findByText("controller.updates.mode.prod");
    await fireEvent.click(within(section).getByText("common.refresh"));
    await waitFor(() => expect(calls(ui, "GET", "/controller/updates/images")).toHaveLength(2));
  });

  it("is hidden and not asked without the capability", async () => {
    const ui = testUI({ fixtures: [...FLEET, "controller-updates-images.200"], answers: { "GET /controller/status": statusWith({ update_images: false }) } });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    expect(screen.queryByTestId("controller-update-images")).toBeNull();
    expect(calls(ui, "GET", "/controller/updates/images")).toHaveLength(0);
  });

  it("is hidden when the route answers 501", async () => {
    const ui = testUI({ fixtures: [...FLEET, "controller-status.200", "controller-updates-images.501"] });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Updates });
    await screen.findByText("Kitchen");
    await waitFor(() => expect(calls(ui, "GET", "/controller/updates/images")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId("controller-update-images")).toBeNull());
    expect(ui.toastSpy.error).not.toHaveBeenCalled();
  });
});

describe("Controller Updates — an update that does not end well", () => {
  it("is cancelled after the question, where the server can", async () => {
    const ui = testUI({ fixtures: FLEET, answers: { "GET /controller/status": statusWith({ update_withdrawal: true }), "POST /controller/updates/consent/withdraw": { status: 204 } } });
    await ui.controller.loadStatus();
    render(Harness, { ui, page: Updates });
    const button = await screen.findByText("controller.updates.withdraw");
    ui.answer("GET /controller/updates", EMPTY_QUEUE["GET /controller/updates"]);
    await fireEvent.click(button);
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.updates.withdrawn"));
    expect(ui.confirmSpy).toHaveBeenCalledTimes(1);
    expect(calls(ui, "POST", "/controller/updates/consent/withdraw")[0].body).toEqual({ node_id_hex: L, target_software_version: 2 });
    await waitFor(() => expect(screen.queryByText("controller.updates.withdraw")).toBeNull());
  });

  it("is not offered a cancel where the server cannot", async () => {
    render(Harness, { ui: testUI({ fixtures: FLEET }), page: Updates });
    await screen.findByText("controller.updates.status.queued");
    expect(screen.queryByText("controller.updates.withdraw")).toBeNull();
  });

  it("says how the last attempt failed, also later, and since when one waits", async () => {
    const q = body<{ queue: object[]; failures?: object[] }>("controller-updates.200");
    q.queue = q.queue.map((u) => ({ ...u, queued_at: "2026-10-20T08:00:00Z" }));
    q.failures = [{ node_id_hex: S, target_software_version: 5, failed_at: "2026-10-20T09:00:00Z", error: "image refused" }];
    const ui = testUI({ fixtures: FLEET, answers: { "GET /controller/updates": { status: 200, body: q } } });
    render(Harness, { ui, page: Updates });
    await waitFor(() => expect(within(row("Contact Sensor")).getByTestId("update-failed")).toHaveTextContent("image refused"));
    expect(row("Kitchen")).toHaveTextContent("controller.updates.queued_since");
  });
});

describe("Controller Updates — a check that outlasts its request", () => {
  const check = async (reason: "limit" | "network") => {
    const ui = testUI({ fixtures: FLEET });
    ui.client.checkUpdates = () => Promise.reject(new NoAnswerError(reason, { kind: "update_check", method: "POST", path: "/controller/updates/check", write: true }));
    render(Harness, { ui, page: Updates });
    await fireEvent.click(await screen.findByText("controller.updates.check_all"));
    await new Promise((r) => setTimeout(r, 20));
    return ui;
  };

  it("runs on, and is no failure, until the server says that it ended", async () => {
    const ui = await check("limit");
    expect(ui.toastSpy.error).not.toHaveBeenCalled();
    expect(screen.getByText("controller.updates.check_all")).toBeDisabled();
    ui.controller.applyEvent({ type: "update", data: { update_kind: "check_finished" } } as never);
    await waitFor(() => expect(screen.getByText("controller.updates.check_all")).toBeEnabled());
  });

  it("is a failure where the server was not reached", async () => {
    const ui = await check("network");
    expect(ui.toastSpy.error).toHaveBeenCalledTimes(1);
    expect(screen.getByText("controller.updates.check_all")).toBeEnabled();
  });
});
