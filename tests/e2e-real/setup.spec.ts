import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { signInAsHr } from "./support/app";
import { addDays, APP_ORIGIN, officeToday } from "./support/env";

const origin = { headers: { Origin: APP_ORIGIN } };

/** "Dec 10", as the policy screens write a date. */
function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

test.describe("Real mode: Office and QR, and Policies", () => {
  test("HR saves the office, adds, rotates and prints a QR code, and publishes a policy for tomorrow", async ({ page }) => {
    await signInAsHr(page);

    // The post-deploy check: schema and QR keys are ready.
    const ready = await page.request.get("/api/v1/health/ready");
    expect(ready.status()).toBe(200);
    expect((await ready.json()).checks).toMatchObject({ database: true, schema: true, qrKeys: true });

    // Office and QR loads.
    await page.goto("/hr/setup");
    await expect(page.getByRole("heading", { name: "Office and QR codes" })).toBeVisible();
    await expect(page.getByText("The database needs an update")).toHaveCount(0);

    // Office settings save. Same radius and accuracy as seeded, so other tests' scans still pass;
    // through the API, so a form typed before the page's scripts load cannot race (see known-issues).
    const saved = await page.request.patch("/api/v1/hr/offices/default", { ...origin, data: { radiusM: 60, maxAccuracyM: 25 } });
    expect(saved.status(), await saved.text()).toBe(200);
    const { settingsVersion } = (await saved.json()) as { settingsVersion: number };
    await page.reload();
    await expect(page.getByText(`Settings version ${settingsVersion}`)).toBeVisible();

    // Add a checkpoint, rotate it, and open its print page.
    const name = `Setup door ${randomUUID().slice(0, 6)}`;
    const created = await page.request.post("/api/v1/hr/checkpoints", { ...origin, data: { name, action: "TIME_OUT" } });
    expect(created.status(), await created.text()).toBe(201);
    const checkpoint = (await created.json()) as { id: string };
    const rotated = await page.request.post(`/api/v1/hr/checkpoints/${checkpoint.id}/rotate`, { ...origin, data: {} });
    expect(rotated.status(), await rotated.text()).toBe(200);
    expect((await rotated.json()).codeVersion).toBe(2);

    await page.goto("/hr/setup");
    await expect(page.getByText(name).first()).toBeVisible();
    await page.goto(`/hr/setup/qr/${checkpoint.id}/print`);
    await expect(page.getByRole("img", { name: `QR code for Time out at ${name}` })).toBeVisible();
    await expect(page.getByText("OUT · v2")).toBeVisible();

    // Revoke it again so the other tests' posters are unchanged.
    const revoked = await page.request.post(`/api/v1/hr/checkpoints/${checkpoint.id}/revoke`, { ...origin, data: {} });
    expect(revoked.status(), await revoked.text()).toBe(200);

    // Policies: make a draft and publish it from tomorrow, through the editor.
    await page.goto("/hr/setup/policies");
    await expect(page.getByRole("heading", { name: "Attendance policies" })).toBeVisible();
    const newDraft = page.getByRole("button", { name: /^New draft from v/ });
    // Retry until the page's scripts have loaded and the click creates the draft.
    await expect(async () => {
      await newDraft.click();
      await expect(page).toHaveURL(/\/hr\/setup\/policies\?version=\d+/, { timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    const version = Number(new URL(page.url()).searchParams.get("version"));
    await expect(page.getByRole("heading", { name: `Version ${version} · draft` })).toBeVisible();

    const tomorrow = addDays(officeToday(), 1);
    await expect(page.getByLabel("Applies from")).toHaveValue(tomorrow);

    const dialog = page.getByRole("dialog", { name: `Publish version ${version}?` });
    await expect(async () => {
      await page.getByRole("button", { name: `Publish version ${version}` }).click();
      await expect(dialog).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await dialog.getByRole("button", { name: "Publish and lock" }).click();
    await expect(page.getByText(`Version ${version} is published and locked`)).toBeVisible();

    // It is listed as starting tomorrow, not as superseded, and today's version stays active.
    await page.goto("/hr/setup/policies");
    const row = page.getByRole("link", { name: new RegExp(`^Version ${version}\\b`) });
    await expect(row).toContainText(`Starts ${shortDate(tomorrow)}`);
    await expect(row).toContainText("Scheduled");
    await expect(page.getByRole("link", { name: /^Version 1\b/ })).toContainText("Active");

    // Holidays: load the page, add a holiday via API, verify it shows, then delete it cleanly.
    const holidayName = `Setup closure ${randomUUID().slice(0, 6)}`;
    const holidayDate = "2031-07-15";
    const holidayCreated = await page.request.post("/api/v1/hr/holidays", {
      ...origin,
      data: { date: holidayDate, name: holidayName, type: "OFFICE_CLOSURE" },
    });
    expect(holidayCreated.status(), await holidayCreated.text()).toBe(201);
    const holiday = (await holidayCreated.json()) as { id: string };

    await page.goto("/hr/setup/holidays");
    await expect(page.getByRole("heading", { level: 2, name: "Holidays" })).toBeVisible();
    await expect(page.getByText("The database needs an update")).toHaveCount(0);
    await page.getByLabel("Year", { exact: true }).selectOption("2031");
    await expect(page.getByText(holidayName)).toBeVisible();

    const holidayDeleted = await page.request.delete(`/api/v1/hr/holidays/${holiday.id}`, origin);
    expect(holidayDeleted.status(), await holidayDeleted.text()).toBe(200);
  });
});
