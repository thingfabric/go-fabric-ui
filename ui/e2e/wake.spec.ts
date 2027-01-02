// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// A request to a sleeping device, in a browser. The server's sensor sleeps and
// wakes a second after something waits for it, too soon to cancel: where a
// test needs the wait to last, the browser holds the request that waits and
// answers its cancel; the refusal before it is the server's.
import { expect, test, type Page, type Route } from "@playwright/test";

const SENSOR = "Contact Sensor";

async function ask(page: Page) {
  await page.goto("/#/controller/nodes");
  await page.getByRole("row", { name: new RegExp(SENSOR) }).getByRole("button", { name: "Interview" }).click();
  const notice = page.getByTestId("wake-entry");
  await expect(notice).toContainText(`Read the device again, ${SENSOR}`);
  await expect(notice).toContainText("The device is asleep");
  await expect(notice).toBeFocused();
  return notice;
}

/** Holds the request that waits; cancel answers the DELETE. */
async function hold(page: Page, cancel: { status: number; body?: string }) {
  const waiting: Route[] = [];
  const cancels: string[] = [];
  await page.route(/[?&]wake_operation=/, (r) => void waiting.push(r));
  await page.route(/\/wake\/operations\/[^/]+$/, (r) => {
    if (r.request().method() !== "DELETE") return r.fallback();
    cancels.push(r.request().url());
    return r.fulfill({ contentType: "application/problem+json", ...cancel });
  });
  return { waiting, cancels };
}

test("turned down, nothing waits", async ({ page }) => {
  const { waiting } = await hold(page, { status: 204 });
  const notice = await ask(page);
  await notice.getByRole("button", { name: "Do not send" }).click();
  await expect(notice).toHaveCount(0);
  expect(waiting).toHaveLength(0);
});

test("a wait counts down on every page, and a cancel in time sends nothing", async ({ page }) => {
  const { waiting, cancels } = await hold(page, { status: 204 });
  const notice = await ask(page);
  await notice.getByRole("button", { name: "Send when it wakes" }).click();
  await expect(notice.getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(waiting).toHaveLength(1);

  for (const hash of ["#/controller/settings", "#/node/status"]) {
    await page.evaluate((h) => (location.hash = h), hash);
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(notice.getByTestId("wake-left")).toHaveText(/^14:\d\d left$/);
  }
  const before = await notice.getByTestId("wake-left").textContent();
  await expect(notice.getByTestId("wake-left")).not.toHaveText(before ?? "");

  await notice.getByRole("button", { name: "Cancel" }).click();
  await expect(notice).toContainText("Cancelled. Nothing was sent.");
  expect(cancels).toHaveLength(1);
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
});

test("a cancel that comes too late says so, and the result follows", async ({ page }) => {
  const problem = { type: "about:blank", code: "conflict", title: "Too late to cancel", status: 409 };
  const { waiting } = await hold(page, { status: 409, body: JSON.stringify(problem) });
  const notice = await ask(page);
  await notice.getByRole("button", { name: "Send when it wakes" }).click();
  await notice.getByRole("button", { name: "Cancel" }).click();
  await expect(notice).toContainText("Too late to cancel: it was sent. The result follows.");
  await expect(notice.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await waiting[0].fulfill({ status: 204 });
  await expect(notice).toContainText("Done: the device has accepted it.");
});

// Last: the server tells every page of this end for 15 minutes.
test("the server sends it when the device wakes, and its end is there after a reload", async ({ page }) => {
  const notice = await ask(page);
  await notice.getByRole("button", { name: "Send when it wakes" }).click();
  await expect(notice).toContainText("Done: the device has accepted it.", { timeout: 10_000 });
  await page.reload();
  await expect(notice).toContainText(SENSOR);
  await expect(notice).toContainText("Done: the device has accepted it.");
});
