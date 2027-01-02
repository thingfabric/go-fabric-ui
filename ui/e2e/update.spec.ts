// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The server was updated under a page: the files of the version before are
// gone. A 404 by the browser's route stands in for the new server.
import { expect, test, type Page } from "@playwright/test";

const gone = (page: Page, files: RegExp) => page.route(files, (r) => r.fulfill({ status: 404, contentType: "text/plain", body: "404 page not found" }));

test("a page whose scripts are gone says so instead of staying blank", async ({ page }) => {
  await gone(page, /\/assets\/index-[^/]+\.js$/);
  await page.goto("/");
  await expect(page.getByText("This page could not be loaded.")).toBeVisible();
});

test("a page that loads shows no such text", async ({ page }) => {
  await page.goto("/#/node/status");
  await expect(page.getByTestId("node-status")).toBeVisible();
  await expect(page.locator("[data-load-failed]")).toHaveCount(0);
});

test.describe("a scan whose chunk is gone", () => {
  test.use({ permissions: ["camera"] });
  test("offers to reload the page", async ({ page }) => {
    await gone(page, /\/assets\/scan-[^/]+\.js$/);
    await page.goto("/#/controller/commission");
    await page.getByRole("button", { name: "Scan QR code" }).click();
    const notice = page.getByTestId("scan-outdated");
    await expect(notice).toContainText("The scanner could not be loaded.");
    await notice.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByTestId("scan-outdated")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Scan QR code" })).toBeVisible();
  });
});
