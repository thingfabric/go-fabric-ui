// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// One smoke per page: the page loads from the committed bundle, renders
// what the e2e server's doubles serve (the fixtures' data), and the
// browser logs no error on the way. Full flows stay with the vitest page
// tests and the Go end-to-end tests.
import { expect, test, type Page, type Request } from "@playwright/test";

type Smoke = { name: string; hash: string; shows: (page: Page) => ReturnType<Page["getByTestId"]> };

const L = "0000000000000011";

const SMOKES: Smoke[] = [
  { name: "node status", hash: "#/node/status", shows: (p) => p.getByTestId("node-config") },
  { name: "node pair", hash: "#/node/pair", shows: (p) => p.getByTestId("ecosystem-hints") },
  { name: "node fabrics", hash: "#/node/fabrics", shows: (p) => p.getByText("Home", { exact: true }).first() },
  { name: "node selection", hash: "#/node/selection", shows: (p) => p.getByText("Kitchen lamp").first() },
  { name: "node endpoints", hash: "#/node/endpoints", shows: (p) => p.getByTestId("endpoint").first() },
  { name: "node endpoint", hash: "#/node/endpoint/2", shows: (p) => p.getByTestId("endpoint-title") },
  { name: "node surface", hash: "#/node/surface", shows: (p) => p.getByTestId("surface-head") },
  { name: "node diagnostics", hash: "#/node/diagnostics", shows: (p) => p.getByTestId("occupancy") },
  { name: "node topology", hash: "#/node/topology", shows: (p) => p.getByText("Kitchen lamp").first() },
  { name: "second node status", hash: "#/node/second/status", shows: (p) => p.getByTestId("node-status").filter({ hasText: "[::]:5541" }) },
  { name: "second node manage", hash: "#/node/second/status", shows: (p) => p.getByTestId("node-manage-hint") },
  { name: "second node selection", hash: "#/node/second/selection", shows: (p) => p.getByTestId("exposure-reason") },
  { name: "controller nodes", hash: "#/controller/nodes", shows: (p) => p.getByText("Kitchen").first() },
  { name: "controller network", hash: "#/controller/nodes?tab=network", shows: (p) => p.getByRole("button", { name: "Peer node Light, OK" }) },
  { name: "controller commission", hash: "#/controller/commission", shows: (p) => p.getByRole("button", { name: "Scan QR code" }) },
  { name: "controller settings", hash: "#/controller/settings", shows: (p) => p.getByTestId("controller-info") },
  // The controller's software updates and stored images (contract 0.19.0).
  { name: "controller updates", hash: "#/controller/updates", shows: (p) => p.getByTestId("controller-update-images").getByText("Production") },
  // The controller's diagnostics (contract 0.9.0).
  { name: "controller diagnostics", hash: "#/controller/diagnostics", shows: (p) => p.getByTestId("peer-link").first() },
  // The onboarding inventory (contract 0.13.0): the e2e server runs in
  // token mode, where the handler serves no code, so
  // the route shows its not-served state and the tab is hidden.
  { name: "controller inventory", hash: "#/controller/inventory", shows: (p) => p.getByText("This host does not serve the inventory.") },
  ...["overview", "endpoints", "inventory", "events", "attributes", "commands", "acl", "bindings", "icd", "window", "fabrics", "updates"].map((tab) => ({
    name: `controller node ${tab}`,
    hash: `#/controller/node/${L}?tab=${tab}`,
    shows: (p: Page) => p.getByTestId("node-title"),
  })),
  { name: "operation", hash: "#/operation", shows: (p) => p.getByTestId("log-record").first() },
  // Completeness against go-fabric v0.18.0 (contract 0.7.0).
  { name: "node status attestation", hash: "#/node/status", shows: (p) => p.getByTestId("node-attestation") },
  { name: "node diagnostics reannounce", hash: "#/node/diagnostics", shows: (p) => p.getByTestId("node-reannounce") },
  { name: "node fabrics erase", hash: "#/node/fabrics", shows: (p) => p.getByTestId("node-erase") },
  { name: "controller commission terms", hash: "#/controller/commission", shows: (p) => p.getByTestId("commission-terms") },
  // The BLE decision (contract 0.7.1): the network select, with the default preselected.
  { name: "controller commission ble", hash: "#/controller/commission", shows: (p) => p.getByLabel("Network for the device") },
  // The diagnostic reports (contract 0.24.0): the memory controller keeps
  // its start report; the e2e node keeps none and shows the empty list.
  { name: "controller diagnostic reports", hash: "#/controller/diagnostics", shows: (p) => p.getByTestId("reports-card").getByRole("cell", { name: "Start" }) },
  { name: "node diagnostic reports", hash: "#/node/diagnostics", shows: (p) => p.getByTestId("reports-card").getByText("No reports kept.") },
];

// collectViolations records every Content-Security-Policy violation of the
// page from before its first script; violations() reads them. Chromium
// also logs each as a console error, which the smokes collect besides.
async function collectViolations(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __cspViolations: string[] }).__cspViolations = seen;
    document.addEventListener("securitypolicyviolation", (e) => seen.push(`${e.effectiveDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
  });
  return () => page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations);
}

// QUIET_MS is how long no request but the streams may be pending before
// settled() takes the page as loaded.
const QUIET_MS = 500;

// watch collects what every test asserts at its end: console errors, page
// errors and policy violations. clean() asserts none came. settled() waits until no request but the
// event streams is pending and none started for QUIET_MS: the streams are long-lived fetch
// requests, so the network itself never goes idle.
async function watch(page: Page): Promise<{ errors: string[]; settled: () => Promise<void>; clean: () => Promise<void> }> {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  const pending = new Set<Request>();
  let last = Date.now();
  const isStream = (r: Request) => new URL(r.url()).pathname.endsWith("/stream");
  page.on("request", (r) => {
    if (isStream(r)) return;
    pending.add(r);
    last = Date.now();
  });
  const done = (r: Request) => {
    if (pending.delete(r)) last = Date.now();
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  const violations = await collectViolations(page);
  return {
    errors,
    settled: () => expect.poll(() => pending.size === 0 && Date.now() - last >= QUIET_MS, { timeout: 15_000 }).toBe(true),
    clean: async () => {
      expect(await violations()).toEqual([]);
      expect(errors).toEqual([]);
    },
  };
}

for (const s of SMOKES) {
  test(s.name, async ({ page }) => {
    const w = await watch(page);
    const resp = await page.goto("/" + s.hash);
    expect(resp?.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
    await expect(s.shows(page)).toBeVisible();
    await w.settled();
    await w.clean();
  });
}

// The open pairing window under the policy: its QR code and its countdown
// ring, whose transition is set through the CSSOM (style:transition), not
// a style attribute the policy would refuse.
// The found updates are the server's (contract 0.21.0, issue #115): shown
// on open, kept through a check and a reload of the page.
test("the updates page shows the server's found updates, checks every node and keeps the result", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/controller/updates");
  const fleet = page.getByTestId("controller-updates");
  const kitchen = fleet.getByRole("row").filter({ hasText: "Kitchen" });
  const sensor = fleet.getByRole("row").filter({ hasText: "Contact Sensor" });
  await expect(kitchen.getByTestId("updates-row-found")).toHaveText("1.1.0");
  await expect(sensor.getByTestId("updates-row-found")).toHaveText("2.4");
  await expect(sensor.getByTestId("updates-row-error")).toContainText("the ledger did not answer");
  await page.getByRole("button", { name: "Check all nodes" }).click();
  await w.settled();
  await page.reload();
  await expect(kitchen.getByTestId("updates-row-found")).toHaveText("1.1.0");
  await w.settled();
  await w.clean();
});

// The rename dialog (issue #115) opens with the node's label under the policy.
test("the rename dialog opens with the node's label", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/controller/node/0000000000000011");
  await page.getByTestId("node-rename").click();
  await expect(page.getByTestId("rename-label")).toHaveValue("Kitchen");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("rename-dialog")).toHaveCount(0);
  await w.clean();
});

// Commands from the node page (contract 0.29.0): the forms come from the
// cluster's model, and the attribute tab reads back what the command did.
test("a command without fields and one with fields are sent, a refusal is shown", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/controller/node/0000000000000011?tab=commands");
  await page.getByLabel("Endpoint", { exact: true }).selectOption("1");
  await page.getByLabel("Cluster", { exact: true }).selectOption("0x0006");
  await page.getByLabel("Command", { exact: true }).selectOption({ label: "Toggle (0x0002)" });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByTestId("command-result")).toContainText("Success");

  await page.getByLabel("Cluster", { exact: true }).selectOption("0x0003");
  await page.getByLabel("Command", { exact: true }).selectOption({ label: "Identify (0x0000)" });
  await page.getByLabel("identifyTime").fill("7");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByTestId("command-result")).toContainText("Success");

  await page.getByLabel("Command", { exact: true }).selectOption({ label: "TriggerEffect (0x0040)" });
  await page.getByLabel("effectIdentifier").selectOption({ label: "Okay (2)" });
  await page.getByLabel("effectVariant").selectOption({ label: "Default (0)" });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByTestId("command-result")).toContainText("Unsupported command");

  await page.getByRole("tab", { name: "Attributes" }).click();
  await page.getByLabel("Endpoint", { exact: true }).selectOption("1");
  await page.getByLabel("Cluster", { exact: true }).selectOption("0x0003");
  await page.getByLabel("Attribute", { exact: true }).selectOption({ label: "IdentifyTime (0x0000)" });
  await page.getByRole("button", { name: "Read", exact: true }).click();
  await expect(page.getByTestId("attribute-value")).toHaveText("7");
  await page.getByLabel("IdentifyTime", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await expect(page.getByTestId("attribute-value")).toHaveText("0");
  await w.clean();
});

test("the pairing window opens with its ring without a policy violation", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/node/pair");
  await page.getByRole("button", { name: /^(Share with another system|Open pairing window)$/ }).click();
  await expect(page.getByTestId("pair-qr")).toBeVisible();
  await expect(page.locator("circle[stroke-dasharray]")).toHaveCSS("transition", /stroke-dashoffset 1s linear/);
  await page.getByRole("button", { name: /^(Stop sharing|Close pairing window)$/ }).click();
  await w.clean();
});

// The QR scan under the policy: Chromium's fake camera (the launch flags in
// playwright.config.ts) feeds the video, and neither the stream nor the
// decoder needs a source the policy lacks.
test.describe("camera", () => {
  test.use({ permissions: ["camera"] });
  test("the QR scan opens the camera without a policy violation", async ({ page }) => {
    const w = await watch(page);
    await page.goto("/#/controller/commission");
    await page.getByRole("button", { name: "Scan QR code" }).click();
    await expect(page.getByTestId("scan-view")).toBeVisible();
    await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
    await page.waitForTimeout(1500);
    await w.clean();
  });
});

test("the node selector lists both nodes and switches to the second", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/node/status");
  const selector = page.getByLabel("Node", { exact: true });
  await expect(selector).toBeVisible();
  await selector.selectOption("second");
  await expect(page).toHaveURL(/#\/node\/second\/status$/);
  await expect(page.getByTestId("node-status")).toContainText("[::]:5541");
  await w.clean();
});

// The node registry (contract 0.6.0): create a node from the selector, find
// it listed and on its selection page, delete it with both confirmations
// from its status page and land on the default node.
test("a node is created from the selector and deleted from its status page", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/node/status");
  const selector = page.getByLabel("Node", { exact: true });
  await expect(selector).toBeVisible();
  const before = await selector.locator("option").count();
  await selector.selectOption({ label: "Create node…" });
  const dialog = page.getByTestId("node-create-dialog");
  await dialog.getByLabel("Name").fill("Alexa");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/#\/node\/alexa\/selection$/);
  await expect(page.getByLabel("Node", { exact: true }).locator("option")).toHaveCount(before + 1);
  await expect(page.getByLabel("Node", { exact: true })).toHaveValue("alexa");

  await page.goto("/#/node/alexa/status");
  await expect(page.getByTestId("node-config-source")).toContainText("allocated");
  await page.getByTestId("node-manage-delete").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete node…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete for good" }).click();
  await expect(page).toHaveURL(/#\/node\/status$/);
  await expect(page.getByLabel("Node", { exact: true }).locator("option")).toHaveCount(before);
  await w.clean();
});

// Re-announce from the diagnostics page (contract 0.7.0): the admin route
// answers and the page says so.
test("the node re-announces from the diagnostics page", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/node/diagnostics");
  await page.getByTestId("node-reannounce").click();
  await expect(page.getByText("The node announced its records again.")).toBeVisible();
  await w.clean();
});

// A commissioning with a Terms and Conditions acknowledgement on the memory
// controller (contract 0.7.0): the steps it reports appear under the
// progress.
test("a commissioning with terms lists its steps", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/controller/commission");
  await page.getByLabel("Pairing code").fill("34970112332");
  await page.getByTestId("commission-terms").locator("summary").click();
  await page.getByTestId("commission-terms-version").fill("1");
  await page.getByTestId("commission-terms-acknowledgements").fill("1");
  await page.getByRole("button", { name: "Commission", exact: true }).click();
  await expect(page.getByTestId("commission-steps")).toContainText("Subscribe");
  await expect(page.getByText("Commissioned", { exact: true })).toBeVisible();
  await w.clean();
});

// The BLE decision (contract 0.7.1): on a host with a central the default
// credential is preselected, so no hint shows, and a commissioning
// without a choice uses it — the progress says Bluetooth LE is used. The
// memory controller commissions its one device once (the terms flow
// above did), so the result is not asserted here: the decision comes
// before it.
test("a commissioning without a choice uses the preselected network", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/controller/commission");
  await expect(page.getByLabel("Network for the device")).toHaveValue("thread:mesh");
  await expect(page.getByTestId("commission-ble-hint")).toHaveCount(0);
  await page.getByLabel("Pairing code").fill("34970112332");
  const answer = page.waitForResponse((r) => r.url().endsWith("/controller/commission") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Commission", exact: true }).click();
  await expect(page.getByTestId("commission-ble")).toHaveText("Bluetooth LE: used");
  // The device is commissioned already: the answer is 404, and the
  // browser logs that one resource error.
  expect((await answer).status()).toBe(404);
  const i = w.errors.findIndex((e) => e.includes("status of 404"));
  if (i >= 0) w.errors.splice(i, 1);
  await w.clean();
});

// The erase (contract 0.7.0), last: it empties the default node's fabrics.
// Two confirmations, then the toast and the notice while the status is
// polled.
test("the node is erased after two confirmations", async ({ page }) => {
  const w = await watch(page);
  await page.goto("/#/node/fabrics");
  await page.getByTestId("node-erase").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Erase node…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Erase for good" }).click();
  await expect(page.getByText(/erased\.$/)).toBeVisible();
  await expect(page.getByTestId("node-erased")).toBeVisible();
  await expect(page.getByText("Home", { exact: true })).toHaveCount(0, { timeout: 10_000 });
  await w.clean();
});

// A pending node (contract 0.23.0): the e2e server's "waiting" node is a
// pending NodeSwitch. Its status page names the host's reason, its pairing
// page offers no codes, and an open page turns to the running node when
// the host sets one — the node stream ends and the page reads it again,
// without a reload.
test("a pending node shows its reason and turns to running without a reload", async ({ page, request }) => {
  expect((await request.post("/e2e/waiting/pending")).status()).toBe(204);
  const w = await watch(page);
  await page.goto("/#/node/waiting/pair");
  await expect(page.getByTestId("pair-pending")).toContainText("Waiting for the first device list.");
  await page.goto("/#/node/waiting/status");
  await expect(page.getByTestId("node-pending-reason")).toHaveText("Waiting for the first device list.");
  await expect(page.getByTestId("node-status")).toHaveCount(0);
  // The host keeps the failed start's report (0.26.0): the status links
  // it, and the Diagnostics page lists and opens it while pending.
  await page.getByTestId("node-pending-report").click();
  await expect(page.getByTestId("node-diag-pending")).toContainText("Waiting for the first device list.");
  await expect(page.getByTestId("report-open")).toBeVisible();
  await page.goto("/#/node/waiting/status");
  await expect(page.getByTestId("node-pending-reason")).toHaveText("Waiting for the first device list.");
  await w.settled();
  let reloaded = false;
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) reloaded = true;
  });
  expect((await request.post("/e2e/waiting/start")).status()).toBe(204);
  await expect(page.getByTestId("node-status")).toContainText("[::]:5542", { timeout: 15_000 });
  await expect(page.getByTestId("node-pending")).toHaveCount(0);
  expect(reloaded).toBe(false);
  await w.clean();
});
