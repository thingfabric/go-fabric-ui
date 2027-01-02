// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { fixture, fixtureFetch, testUI } from "../../../test/support";
import { createClient } from "../../api/client";
import Settings from "./Settings.svelte";
import { createTranslator } from "../../i18n";

afterEach(cleanup);

describe("Controller Settings", () => {
  it("shows the label, the credentials by name and the controller's identity", async () => {
    render(Harness, { ui: testUI({ fixtures: ["controller-status.200", "controller-credentials.200"] }), page: Settings });
    expect(await screen.findByText("HomeNet")).toBeInTheDocument();
    expect(screen.getByTestId("credentials")).not.toHaveTextContent("secret-passphrase");
    const info = screen.getByTestId("controller-info");
    expect(info).toHaveTextContent("0x0000000000000001");
    expect(info).toHaveTextContent("controller.settings.cap.ota");
    expect((screen.getByLabelText("controller.settings.label") as HTMLInputElement).value).toBe("fabric-ui");
  });

  it("sets the fabric label", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200", "controller-fabric-label.204"] });
    render(Harness, { ui, page: Settings });
    await screen.findByText("HomeNet");
    await fireEvent.input(screen.getByLabelText("controller.settings.label"), { target: { value: "Home" } });
    await fireEvent.click(screen.getAllByText("common.save")[0]);
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.settings.label_saved"));
    expect(ui.sent.find((s) => s.method === "PUT")?.body).toEqual(fixture("controller-fabric-label.204").request.body);
  });

  it("stores a Wi-Fi credential write-only and clears the secret", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200", "controller-credentials-set.204"] });
    render(Harness, { ui, page: Settings });
    await screen.findByText("HomeNet");
    await fireEvent.input(screen.getByLabelText("controller.settings.col_id"), { target: { value: "office" } });
    await fireEvent.input(screen.getByLabelText("controller.settings.ssid"), { target: { value: "Office" } });
    const pass = screen.getByLabelText("controller.settings.passphrase") as HTMLInputElement;
    expect(pass.type).toBe("password");
    await fireEvent.input(pass, { target: { value: "office-passphrase" } });
    await fireEvent.click(screen.getByText("controller.settings.credential_add"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.settings.credential_saved"));
    expect(ui.sent.find((s) => s.method === "PUT")?.body).toEqual(fixture("controller-credentials-set.204").request.body);
    await waitFor(() => expect(pass.value).toBe(""));
  });

  it("removes a credential after the confirmation", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200", "controller-credentials-remove.204"] });
    render(Harness, { ui, page: Settings });
    await screen.findAllByText("mesh");
    await fireEvent.click(screen.getAllByText("common.remove")[1]);
    await waitFor(() => expect(ui.sent.some((s) => s.method === "DELETE" && s.path.endsWith("kind=thread&id=mesh"))).toBe(true));
  });
});

describe("Controller Settings — capabilities and the credential form", () => {
  it("shows the diagnostics capability", async () => {
    render(Harness, { ui: testUI({ fixtures: ["controller-status.200", "controller-credentials.200"] }), page: Settings });
    const info = await screen.findByTestId("controller-info");
    expect(info).toHaveTextContent("controller.settings.cap.diagnostics");
  });

  it("clears the typed secret when the kind changes, and refuses a dataset that is not hex bytes", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200", "controller-credentials-set.204"] });
    render(Harness, { ui, page: Settings });
    await screen.findByText("HomeNet");
    await fireEvent.input(screen.getByLabelText("controller.settings.col_id"), { target: { value: "mesh2" } });
    await fireEvent.input(screen.getByLabelText("controller.settings.passphrase"), { target: { value: "office-passphrase" } });
    await fireEvent.change(screen.getByLabelText("controller.settings.col_kind"), { target: { value: "thread" } });
    const dataset = (await screen.findByLabelText("controller.settings.dataset")) as HTMLInputElement;
    expect(dataset.value).toBe("");
    // Not hex, and an odd number of digits.
    for (const bad of ["zz00", "0e08000"]) {
      await fireEvent.input(dataset, { target: { value: bad } });
      await fireEvent.click(screen.getByText("controller.settings.credential_add"));
    }
    expect(ui.toastSpy.error).toHaveBeenCalledWith("controller.settings.dataset_invalid");
    expect(ui.sent.some((s) => s.method === "PUT")).toBe(false);
  });
});

describe("Controller Settings — input while an answer is on its way", () => {
  /** A context whose requests by "METHOD /path" wait until the test lets them go. */
  function held(key: string) {
    let go = () => {};
    const open = new Promise<void>((r) => (go = r));
    const ff = fixtureFetch(["controller-status.200", "controller-credentials.200", "controller-credentials-set.204", "controller-fabric-label.204"]);
    const ui = testUI({
      client: createClient("/api/v1", async (u, init) => {
        if (`${init?.method ?? "GET"} ${u}`.endsWith(key)) await open;
        return ff.fetch(u, init);
      }),
    });
    render(Harness, { ui, page: Settings });
    return { ui, ff, go: () => go() };
  }
  const field = (name: string) => screen.getByLabelText<HTMLInputElement>(`controller.settings.${name}`);
  const type = (name: string, value: string) => fireEvent.input(field(name), { target: { value } });

  it("keeps a label typed before the status answered, and follows the status until then", async () => {
    const { go } = held("GET /api/v1/controller/status");
    expect(screen.getAllByText("common.save")[0].closest("button")).toBeDisabled();
    await type("label", "Attic");
    go();
    await screen.findByText("HomeNet");
    expect(field("label").value).toBe("Attic");
  });

  it("shows the label once a status that failed first is read", async () => {
    const ui = testUI({ fixtures: ["controller-credentials.200"], answers: { "GET /controller/status": { status: 500, body: { type: "x", title: "boom", status: 500, code: "internal" } } } });
    render(Harness, { ui, page: Settings });
    await waitFor(() => expect(ui.controller.statusError).not.toBeNull());
    ui.answer("GET /controller/status", fixture("controller-status.200").response);
    await ui.controller.loadStatus();
    await waitFor(() => expect(field("label").value).toBe("fabric-ui"));
  });

  it("keeps the next credential typed while one is stored, and drops the secret that was", async () => {
    const { ui, go } = held("PUT /api/v1/controller/credentials");
    await screen.findByText("HomeNet");
    await type("col_id", "office");
    await type("ssid", "Office");
    await type("passphrase", "office-passphrase");
    await fireEvent.click(screen.getByText("controller.settings.credential_add"));
    await type("col_id", "garden");
    go();
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    await waitFor(() => expect(field("passphrase").value).toBe(""));
    expect([field("col_id").value, field("ssid").value]).toEqual(["garden", ""]);
  });
});

describe("Controller Settings — the label's limit", () => {
  // The rule is 32 bytes of UTF-8: the hint names bytes and the limit,
  // as the refusal does.
  it("states the limit in bytes, in both catalogues", async () => {
    const ui = testUI({ fixtures: ["controller-status.200", "controller-credentials.200"] });
    render(Harness, { ui, page: Settings });
    expect(await screen.findByText('controller.settings.label_hint:{"max":32}')).toBeInTheDocument();
    const en = createTranslator(() => "en");
    const de = createTranslator(() => "de");
    expect(en("controller.settings.label_hint", { max: 32 })).toMatch(/32 bytes/);
    expect(de("controller.settings.label_hint", { max: 32 })).toMatch(/32 Bytes/);
  });
});

describe("Controller Settings — Thread datasets (0.28.0)", () => {
  const status = ["controller-status.200", "controller-credentials.200", "controller-credentials-set.200", "controller-credentials-set.200-warning"];
  const store = async (id: string, hex: string) => {
    await fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "thread" } });
    await fireEvent.input(await screen.findByLabelText("ID"), { target: { value: id } });
    await fireEvent.input(document.querySelector('input[type="password"]')!, { target: { value: hex } });
    await fireEvent.submit(document.querySelector('[data-testid="credentials"] form')!);
  };

  it("tells one dataset from another, and names a damaged one", async () => {
    const list = structuredClone(fixture("controller-credentials.200").response.body) as { credentials: unknown[] };
    list.credentials.push({ kind: "thread", id: "old", name: "old", dataset: { damaged: true } });
    const ui = testUI({ fixtures: status, answers: { "GET /controller/credentials": { status: 200, body: list } }, t: createTranslator(() => "en") });
    render(Harness, { ui, page: Settings });
    expect(await screen.findByTestId("dataset")).toHaveTextContent("Channel 15 · PAN ID BEEF · Extended PAN ID DEAD00BEEF00CAFE · Timestamp 1766500000");
    expect(screen.getByTestId("dataset-damaged")).toHaveTextContent("Damaged The stored dataset cannot be read. Store it again.");
  });

  it("keeps the server's doubt about a stored dataset on the page until the next one", async () => {
    const ui = testUI({ fixtures: status, t: createTranslator(() => "en") });
    render(Harness, { ui, page: Settings });
    await screen.findByTestId("dataset");
    await store("mesh", "03044d657368");
    expect(await screen.findByRole("alert")).toHaveTextContent('Stored, but the server reports: a newer dataset than "mesh" is known');
    expect(ui.toastSpy.success).not.toHaveBeenCalled();
    ui.answer("PUT /controller/credentials", { status: 200, body: {} });
    await store("attic", "0304417474");
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
