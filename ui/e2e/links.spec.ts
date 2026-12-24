// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// A link from its creation to its removal in a browser (contract 0.28.0),
// against the e2e server's sample: a sleeping switch with two parts, which
// wakes two seconds after an operation asks for it, and a lamp. The same at
// the width of a phone, where nothing may scroll sideways, and by the
// keyboard alone. Each test leaves the lists as it found them.
import { expect, test, type Page } from "@playwright/test";

const SWITCH = "0000000000000021";

/** No page is wider than its window. */
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** Every control in the wizard that is touched is at least 44 px high. */
async function touchable(page: Page) {
  const low = await page.getByTestId("link-wizard").evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>("button, a, label, summary, input[type=search]")]
      .filter((x) => x.offsetHeight > 0 && x.offsetHeight < 44)
      .map((x) => `${x.tagName} ${x.textContent?.trim()} ${x.offsetHeight}`),
  );
  expect(low).toEqual([]);
}

const LINK = "Wall Switch, part 2 controls Ceiling Light";

async function remove(page: Page) {
  await page.getByRole("button", { name: `Remove: ${LINK}`, exact: true }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).last().click();
  await expect(page.getByRole("button", { name: `Remove: ${LINK}`, exact: true })).toHaveCount(0, { timeout: 15_000 });
}

async function createAndRemove(page: Page) {
  await page.goto("#/controller/nodes?tab=links");
  await page.getByRole("link", { name: "Create link" }).first().click();
  await expect(page.getByRole("heading", { name: "What should control?" })).toBeVisible();
  // A button that only reports presses stands there with its reason.
  await expect(page.getByTestId("link-source-unusable").filter({ hasText: "Push Button" })).toContainText("only reports button presses");
  await fits(page);
  await touchable(page);
  await page.getByRole("radio", { name: "Wall Switch, part 2" }).check();
  await page.getByTestId("link-next").click();

  await expect(page.getByRole("heading", { name: "What should be controlled?" })).toBeFocused();
  await page.getByRole("checkbox", { name: "Ceiling Light" }).check();
  await expect(page.getByRole("button", { name: "On/off" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Brightness and level" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Find device" })).toHaveAttribute("aria-pressed", "false");
  await fits(page);
  await touchable(page);
  // Back keeps the choice.
  await page.getByTestId("link-back").click();
  await expect(page.getByRole("radio", { name: "Wall Switch, part 2" })).toBeChecked();
  await page.getByTestId("link-next").click();
  await expect(page.getByRole("checkbox", { name: "Ceiling Light" })).toBeChecked();
  await page.getByTestId("link-next").click();

  await expect(page.getByTestId("link-plan")).toContainText("Wall Switch, part 2 sends to Ceiling Light.");
  await expect(page.getByTestId("link-warnings")).toContainText("Wall Switch is asleep.");
  await fits(page);
  await touchable(page);
  await page.getByTestId("link-apply").click();

  await expect(page.locator('[data-step="await_wake"]')).toContainText("Press a button on the device");
  await expect(page.getByTestId("link-time-left")).toBeVisible();
  await fits(page);
  await expect(page.getByTestId("link-succeeded")).toContainText("Wall Switch, part 2 now controls Ceiling Light.", { timeout: 15_000 });
  // The try-out waits for nothing: the page closes without it.
  await expect(page.getByTestId("link-try-start")).toBeVisible();
  await page.getByTestId("link-done").click();

  await expect(page.getByRole("button", { name: `Remove: ${LINK}`, exact: true })).toBeVisible();
  await fits(page);
  await remove(page);
}

test("create a link, see it listed, remove it", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await createAndRemove(page);
  expect(errors).toEqual([]);
});

test("create and remove a link on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await createAndRemove(page);
});

test("create a link by the keyboard alone", async ({ page }) => {
  await page.goto("#/controller/links/new");
  await expect(page.getByRole("heading", { name: "What should control?" })).toBeVisible();
  const tabTo = async (reached: () => Promise<boolean>) => {
    for (let i = 0; i < 40; i++) {
      if (await reached()) return;
      await page.keyboard.press("Tab");
    }
    throw new Error("the keyboard does not reach the control");
  };
  const on = (l: ReturnType<Page["getByRole"]>) => () => l.evaluate((el) => el === document.activeElement).catch(() => false);
  // The first of the radios takes Tab, the arrows choose.
  await tabTo(() => page.evaluate(() => (document.activeElement as HTMLInputElement)?.type === "radio"));
  await page.keyboard.press("Space");
  const second = page.getByRole("radio", { name: "Wall Switch, part 2" });
  for (let i = 0; i < 10 && !(await second.isChecked()); i++) await page.keyboard.press("ArrowDown");
  await expect(second).toBeChecked();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "What should be controlled?" })).toBeFocused();
  await tabTo(on(page.getByRole("checkbox", { name: "Ceiling Light" })));
  await page.keyboard.press("Space");
  // One function off and on again.
  const level = page.getByRole("button", { name: "Brightness and level" });
  await tabTo(on(level));
  await page.keyboard.press("Space");
  await expect(level).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Space");
  await expect(level).toHaveAttribute("aria-pressed", "true");
  await tabTo(on(page.getByTestId("link-next")));
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "This will be set up" })).toBeFocused();
  const apply = page.getByTestId("link-apply");
  await expect(apply).toBeEnabled();
  await tabTo(on(apply));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Setting up" })).toBeFocused();
  await expect(page.getByTestId("link-succeeded")).toBeVisible({ timeout: 15_000 });
  await tabTo(on(page.getByTestId("link-done")));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: `Remove: ${LINK}`, exact: true })).toBeVisible();
  await remove(page);
});

test("cancel, and come back to an operation that runs", async ({ page }) => {
  await page.goto(`#/controller/links/new?source=${SWITCH}&source_ep=2`);
  // A source chosen before opens the page at the targets.
  await page.getByRole("checkbox", { name: "Ceiling Light" }).check();
  await page.getByTestId("link-next").click();
  await page.getByTestId("link-apply").click();
  await expect(page.locator('[data-step="await_wake"]')).toBeVisible();
  // Leaving the page neither ends nor loses the operation.
  await page.goto("#/controller/nodes");
  await expect(page.getByText("Wall Switch").first()).toBeVisible();
  await page.goto("#/controller/links/new");
  await expect(page.getByTestId("link-run")).toBeVisible();
  await expect(page.locator('[data-step="await_wake"]')).toBeVisible();
  await page.getByTestId("link-cancel").click();
  await expect(page.getByTestId("link-failed")).toContainText("Nothing was changed.");
  await page.getByTestId("link-close").click();
  await expect(page.getByRole("button", { name: `Remove: ${LINK}`, exact: true })).toHaveCount(0);
});
