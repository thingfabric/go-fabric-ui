// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The scan chunk of a page whose server was updated is gone: the pages say
// that, and blame neither the camera nor the photograph.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { testUI } from "../../../test/support";
import Commission from "./Commission.svelte";
import OnboardingInventory from "./OnboardingInventory.svelte";

vi.mock("../../scan", () => {
  throw new TypeError("Failed to fetch dynamically imported module");
});

beforeEach(() => {
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn() } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "mediaDevices");
});

describe("a scan whose code the server no longer has", () => {
  it("offers to reload the page instead of blaming the camera", async () => {
    const ui = testUI();
    ui.reload = vi.fn(async () => {});
    render(Harness, { ui, page: Commission });
    await fireEvent.click(screen.getByText("controller.commission.scan"));
    await new Promise((r) => setTimeout(r, 50));
    expect(ui.toastSpy.error.mock.calls).toEqual([]);
    expect(screen.getByTestId("scan-outdated")).toHaveTextContent("controller.commission.scan_outdated");
    await fireEvent.click(screen.getByText("version.reload"));
    expect(ui.reload).toHaveBeenCalledTimes(1);
  });

  it("does not say that the photograph holds no code", async () => {
    const ui = testUI({ fixtures: ["controller-inventory.200"] });
    render(Harness, { ui, page: OnboardingInventory });
    await fireEvent.click((await screen.findAllByText("controller.inventory.replace"))[0]);
    const input = screen.getByTestId("attach-photo");
    Object.defineProperty(input, "files", { value: [new File(["x"], "code.png", { type: "image/png" })] });
    await fireEvent.change(input);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("photo-none")).toBeNull();
    expect(screen.getByTestId("scan-outdated")).toBeInTheDocument();
  });
});
