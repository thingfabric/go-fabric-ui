// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { ConnectionNotice, VersionNotice } from "./index";
import type { VersionState } from "../version.svelte";

afterEach(cleanup);

describe("ConnectionNotice", () => {
  it("says since when what is shown may be old, and nothing else", async () => {
    const asOf = new Date().setHours(9, 5, 0, 0);
    const r = render(ConnectionNotice, { live: { state: "lost", asOf } });
    expect(screen.getByRole("status")).toHaveTextContent(/^Not connected, as of 0?9:05/);
    await r.rerender({ live: { state: "lost", asOf: null } });
    expect(screen.getByRole("status")).toHaveTextContent("Not connected");
    for (const state of ["unknown", "connecting", "open"] as const) {
      await r.rerender({ live: { state, asOf } });
      expect(screen.queryByRole("status")).toBeNull();
    }
  });
});

describe("VersionNotice", () => {
  const v = (relation: VersionState["relation"], server: string | null = "0.39.0"): VersionState => ({ page: "0.38.0", server, relation });
  it("offers to reload, and closes for a page one minor behind until the server changes again", async () => {
    const onReload = vi.fn();
    const r = render(VersionNotice, { version: v("behind"), onReload });
    expect(screen.getByTestId("version-notice")).toHaveTextContent("0.39.0");
    await fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledTimes(1);
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("version-notice")).toBeNull();
    await r.rerender({ version: v("behind", "0.39.1"), onReload });
    expect(screen.getByTestId("version-notice")).toBeInTheDocument();
  });
  it("stays for a page that is too old or too new, and is silent otherwise", async () => {
    const r = render(VersionNotice, { version: v("stale"), onReload: () => {} });
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    await r.rerender({ version: v("ahead"), onReload: () => {} });
    expect(screen.getByTestId("version-notice")).toHaveTextContent("newer than the server");
    for (const relation of ["unknown", "current"] as const) {
      await r.rerender({ version: v(relation), onReload: () => {} });
      expect(screen.queryByTestId("version-notice")).toBeNull();
    }
  });
});
