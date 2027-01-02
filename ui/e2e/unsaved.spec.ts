// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Unsaved input against a real history and a real unload.
import { expect, test } from "@playwright/test";

test("leaving a page with unsaved input is asked, by link and by back", async ({ page }) => {
  await page.goto("/#/controller/nodes");
  await page.goto("/#/controller/settings");
  const label = page.getByLabel("Fabric label");
  await label.fill("Attic");
  const question = page.getByRole("alertdialog");

  await page.goBack();
  await expect(question).toContainText("Not saved yet: a name.");
  await question.getByRole("button", { name: "Stay" }).click();
  await expect(page).toHaveURL(/#\/controller\/settings$/);
  await expect(label).toHaveValue("Attic");

  await page.evaluate(() => (location.hash = "#/controller/commission"));
  await question.getByRole("button", { name: "Stay" }).click();
  await expect(page).toHaveURL(/#\/controller\/settings$/);

  // Back asks again and leads where it did before.
  await page.goBack();
  await question.getByRole("button", { name: "Discard and go on" }).click();
  await expect(page).toHaveURL(/#\/controller\/nodes$/);
  await page.goForward();
  await expect(label).not.toHaveValue("Attic");
});

test("the browser asks before a page with unsaved input is unloaded", async ({ page }) => {
  await page.goto("/#/controller/settings");
  await page.getByLabel("Fabric label").pressSequentially("x");
  const asked = page.waitForEvent("dialog");
  const closing = page.reload().catch(() => undefined);
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.accept();
  await closing;
});
