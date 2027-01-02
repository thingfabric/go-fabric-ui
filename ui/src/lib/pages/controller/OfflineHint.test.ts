// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The offline hint on a node's page (contract 0.24.0): the newest
// reachability report of a node that is not connected, opened on a click;
// another node or a reconnect drops the report shown.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { fixture, testUI } from "../../../test/support";
import OfflineHint from "./OfflineHint.svelte";

afterEach(cleanup);

const S = "0000000000000012";
const L = "0000000000000011";

async function setup() {
  const ui = testUI({
    fixtures: ["controller-status.200"],
    answers: {
      [`GET /controller/diagnostic-reports?kind=reachability&node=${S}`]: fixture("controller-diagnostic-reports.200-node").response,
      [`GET /controller/diagnostic-reports?kind=reachability&node=${L}`]: { status: 200, body: { reports: [] } },
      "GET /controller/diagnostic-reports/0000000000000003?variant=full": fixture("controller-diagnose.200").response,
    },
  });
  await ui.controller.loadStatus();
  return ui;
}

describe("OfflineHint", () => {
  it("opens the node's newest reachability report and drops it for another node", async () => {
    const ui = await setup();
    const view = render(Harness, { ui, page: OfflineHint, pageProps: { nodeId: S, node: { connection: "disconnected" } } });
    await fireEvent.click(await screen.findByTestId("offline-hint-open"));
    expect(await screen.findByTestId("report-view")).toBeInTheDocument();
    await view.rerender({ ui, page: OfflineHint, pageProps: { nodeId: L, node: { connection: "disconnected" } } });
    await waitFor(() => expect(screen.queryByTestId("report-view")).toBeNull());
    expect(screen.queryByTestId("offline-hint")).toBeNull();
  });

  it("drops the report shown when the node connects again", async () => {
    const ui = await setup();
    const view = render(Harness, { ui, page: OfflineHint, pageProps: { nodeId: S, node: { connection: "disconnected" } } });
    await fireEvent.click(await screen.findByTestId("offline-hint-open"));
    expect(await screen.findByTestId("report-view")).toBeInTheDocument();
    await view.rerender({ ui, page: OfflineHint, pageProps: { nodeId: S, node: { connection: "connected" } } });
    await waitFor(() => expect(screen.queryByTestId("offline-hint")).toBeNull());
    await view.rerender({ ui, page: OfflineHint, pageProps: { nodeId: S, node: { connection: "disconnected" } } });
    await screen.findByTestId("offline-hint");
    expect(screen.queryByTestId("report-view")).toBeNull();
  });
});
