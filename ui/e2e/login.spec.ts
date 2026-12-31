// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The host's admin secret in the browser (contract 0.18.0): the second
// e2e server runs with Options.AdminSecret. The status hands out no token,
// the shell asks for the secret, refuses a wrong one, keeps the right one
// for the tab, sends it on every request and drops it at the sign-out. The address and the secret
// are playwright.config.ts's.
import { expect, test } from "@playwright/test";

const port = Number(process.env.FABRIC_UI_E2E_PORT ?? 18089);
const BASE = `http://127.0.0.1:${port + 1}`;
const SECRET = "e2e-admin-secret";

test("the status carries no token, only admin_secret", async ({ request }) => {
  const res = await request.get(BASE + "/api/v1/node/status");
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.csrf_token).toBeUndefined();
  expect(body.admin_secret).toBe(true);
  expect(body.admin).toBe(false);
  expect((await request.get(BASE + "/api/v1/node/fabrics")).status()).toBe(403);
  expect((await request.get(BASE + "/api/v1/node/fabrics", { headers: { "X-Fabric-UI-Token": SECRET } })).status()).toBe(200);
});

test("the shell asks for the secret, refuses a wrong one and keeps the right one for the tab", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(BASE + "/#/node/fabrics");
  await expect(page.getByTestId("admin-login")).toBeVisible();

  const input = page.getByLabel("Admin secret");
  await input.fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("admin-login-rejected")).toBeVisible();
  await expect(input).toHaveValue("");

  const sent: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/v1/node/fabrics")) sent.push(r.headers()["x-fabric-ui-token"] ?? "-");
  });
  await input.fill(SECRET);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Home", { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("admin-login")).toHaveCount(0);
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.every((t) => t === SECRET)).toBe(true);
  expect(await page.evaluate(() => sessionStorage.getItem("fabric-ui.admin-secret:/"))).toBe(SECRET);

  // A reload in the same tab: no form.
  await page.reload();
  await expect(page.getByText("Home", { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("admin-login")).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByTestId("admin-login")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  await page.reload();
  await expect(page.getByTestId("admin-login")).toBeVisible();
  expect(errors).toEqual([]);
});
