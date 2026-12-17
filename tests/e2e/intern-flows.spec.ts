import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { expectStylesLoaded, watchPageErrors } from "./helpers";

test.use({ viewport: { width: 390, height: 844 } });

/**
 * Chromium stamps an emulated position with the time it was set, and the scan
 * ignores readings from before it started; set it once the selfie screen shows.
 */
async function takeSelfieWithFreshFix(page: Page, context: BrowserContext, action: "Time in" | "Time out") {
  await expect(page.getByRole("heading", { name: `Take a quick selfie to save ${action}` })).toBeVisible();
  await context.setGeolocation({ latitude: 14.5547, longitude: 121.0244, accuracy: 10 });
  await page.getByTestId("confirm-selfie-btn").click();
}

test.describe("Intern mobile flows", () => {
  test("dashboard, history, and tab bar stay cleanly inside 100dvh phone viewport", async ({ page }) => {
    const errors = watchPageErrors(page);
    await page.goto("/dashboard");
    await expectStylesLoaded(page);

    await expect(page.getByText(/Top Realty/i).first()).toBeVisible();
    const tabNav = page.getByRole("navigation", { name: /Primary/i }).or(page.locator("nav").last());
    const box = await tabNav.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(845);

    await page.getByRole("link", { name: "History" }).click();
    await page.waitForURL("**/history");
    await expect(page.getByText(/October 2026/i)).toBeVisible();

    errors.assertClean();
  });

  test("corrections detail reply and replacement request flow work end-to-end", async ({ page }) => {
    const errors = watchPageErrors(page);
    await page.goto("/corrections");
    await expect(page.getByRole("heading", { name: "Corrections" })).toBeVisible();

    await page.goto("/corrections/corr-oct15");
    await expect(page.getByLabel("Add details for HR")).toBeVisible();
    await page.getByLabel("Add details for HR").fill("Confirmed with marketing supervisor at lobby.");
    await page.getByRole("button", { name: "Send reply" }).click();
    await expect(page.getByText("Confirmed with marketing supervisor at lobby.")).toBeVisible();

    await page.getByRole("link", { name: "Send a new request" }).click();
    await page.waitForURL("**/corrections/new?date=2026-10-15&replace=corr-oct15");
    await expect(page.getByText(/replaces your current open request/i)).toBeVisible();

    await page.getByLabel("Time out", { exact: true }).fill("18:10");
    await page
      .getByLabel("Explain what happened")
      .fill("Left immediately after client call with supervisor Maria in Conference Room B.");
    await page.getByRole("button", { name: "Send to HR" }).click();
    await expect(page.getByRole("heading", { name: "Sent to HR" })).toBeVisible();

    errors.assertClean();
  });

  test("a Time in goes from the office code through selfie and location to saved", async ({ page, context }) => {
    const errors = watchPageErrors(page);
    await context.grantPermissions(["geolocation", "camera"]);

    // Opening the panel before React has taken over the page reports a hydration mismatch.
    await page.goto("/scan?camera=off", { waitUntil: "networkidle" });
    await page.getByText(/Developer tools/).click();
    await page.getByRole("button", { name: "IN code" }).click();
    await takeSelfieWithFreshFix(page, context, "Time in");
    await expect(page.getByText("Time in saved")).toBeVisible({ timeout: 20_000 });

    errors.assertClean();
  });

  test("Time in, Done, then Time out on the same page shows the open session and today's hours", async ({
    page,
    context,
  }) => {
    const errors = watchPageErrors(page);
    await context.grantPermissions(["geolocation", "camera"]);

    await page.goto("/scan?camera=off", { waitUntil: "networkidle" });
    await page.getByText(/Developer tools/).click();
    await page.getByRole("button", { name: "IN code" }).click();
    await takeSelfieWithFreshFix(page, context, "Time in");
    await expect(page.getByText("Time in saved")).toBeVisible({ timeout: 20_000 });

    // Back on the scanner, the session opened by this scan is shown.
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText(/^since \d{2}:\d{2}$/)).toBeVisible();

    await page.getByText(/Developer tools/).click();
    await page.getByRole("button", { name: "OUT code" }).click();
    await takeSelfieWithFreshFix(page, context, "Time out");
    await expect(page.getByText("Time out saved")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Credited today")).toBeVisible();

    // Done again: no open session is left.
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText(/Developer tools/)).toBeVisible();
    await expect(page.getByText(/^since /)).toHaveCount(0);

    errors.assertClean();
  });

  test("privacy notice is readable without signing in", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "How your data is handled" })).toBeVisible();
  });

  test("scan camera-off dev flow and /scan/test-codes page load cleanly", async ({ page }) => {
    const errors = watchPageErrors(page);
    await page.goto("/scan/test-codes");
    await expect(page.getByRole("heading", { name: "Test QR codes" })).toBeVisible();

    await page.goto("/scan?camera=off");
    await expect(page.getByText(/Camera off \(developer mode\)/i)).toBeVisible();

    errors.assertClean();
  });
});
