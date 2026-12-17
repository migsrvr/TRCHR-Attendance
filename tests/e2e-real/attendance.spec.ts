import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  createInternViaApi,
  finishInternSetup,
  newIntern,
  setupLinkFrom,
  signInAsHr,
  waitForMail,
} from "./support/app";
import { APP_ORIGIN, addDays, officeToday, previousWorkday } from "./support/env";
import {
  geolocationCalls,
  posterFrame,
  recordGeolocationCalls,
  takeFreshFix,
  withPhone,
  writeCameraFile,
} from "./support/fake-camera";

const cameraDir = mkdtempSync(path.join(tmpdir(), "trchr-e2e-camera-"));
test.afterAll(() => rmSync(cameraDir, { recursive: true, force: true }));

test.describe("Real mode: attendance", () => {
  test("intern scans Time in and Time out through the real scan route", async ({ page }, testInfo) => {
    const intern = newIntern("Scan Test");
    const password = "Scan-pass-2026";

    await signInAsHr(page);
    const internId = await createInternViaApi(page.request, intern, officeToday());

    // The printed posters, as the phone camera will see them.
    const timeInCamera = path.join(cameraDir, "time-in.y4m");
    const timeOutCamera = path.join(cameraDir, "time-out.y4m");
    writeCameraFile(timeInCamera, await posterFrame(page, "Time in"));
    writeCameraFile(timeOutCamera, await posterFrame(page, "Time out"));

    // Time in, on a phone raised to the Time in poster.
    const signedIn = await withPhone(testInfo, "Time in phone", { cameraFile: timeInCamera, jitterMeters: 3 }, async (phone) => {
      await finishInternSetup(phone.page, setupLinkFrom(await waitForMail(intern.email)), password);
      await recordGeolocationCalls(phone.page);
      await phone.page.goto("/scan");
      await expect(phone.page.getByRole("heading", { name: "Take a quick selfie to save Time in" })).toBeVisible();
      // The location is already being watched while the selfie screen shows.
      expect((await geolocationCalls(phone.page)).watches).toBe(1);
      const fixSetAt = Date.now();
      await takeFreshFix(phone.context, 3);
      await expect.poll(async () => (await geolocationCalls(phone.page)).lastWatchFixAt).toBeGreaterThanOrEqual(fixSetAt - 1_000);
      await phone.page.getByTestId("confirm-selfie-btn").click();
      await expect(phone.page.getByRole("heading", { name: "Time in saved" })).toBeVisible({ timeout: 30_000 });
      // The reading taken during the selfie was used: no extra request was needed.
      expect((await geolocationCalls(phone.page)).requests).toBe(0);

      // Done reopens the camera on the same page; the IN poster again records nothing new.
      await phone.page.getByRole("button", { name: "Done" }).click();
      await expect(phone.page.getByText("You're already timed in")).toBeVisible({ timeout: 30_000 });
      return phone.context.storageState();
    });

    // Time out, same intern, now at the Time out poster.
    await withPhone(
      testInfo,
      "Time out phone",
      { cameraFile: timeOutCamera, jitterMeters: -4, storageState: signedIn },
      async (phone) => {
        await phone.page.goto("/scan");
        await expect(phone.page.getByRole("heading", { name: "Take a quick selfie to save Time out" })).toBeVisible();
        await takeFreshFix(phone.context, -4);
        await phone.page.getByTestId("confirm-selfie-btn").click();
        await expect(phone.page.getByRole("heading", { name: "Time out saved" })).toBeVisible({ timeout: 30_000 });
      },
    );

    // HR sees the day in the attendance records.
    await page.goto(`/hr/attendance?q=${encodeURIComponent(intern.name)}`);
    await expect(page.getByText(intern.name).first()).toBeVisible();

    // DTR opens on this month so far, so today's scans are already in it.
    const today = officeToday();
    await page.goto(`/hr/reports?subject=${internId}`);
    await expect(page.getByRole("radio", { name: /This month so far/ })).toBeChecked();
    const todayLabel = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(`${today}T12:00:00Z`),
    );
    const todayRow = page.getByRole("row", { name: new RegExp(`^${todayLabel}\\b`) });
    await expect(todayRow).toBeVisible();
    await expect(todayRow).not.toContainText("No attendance");

    // The CSV uses the same range and has today's line.
    const exportHref = await page.getByRole("link", { name: "Export CSV" }).getAttribute("href");
    expect(exportHref).toContain("period=month_to_date");
    const csv = await (await page.request.get(exportHref!)).text();
    expect(csv).toMatch(new RegExp(`^${today},`, "m"));
  });

  test("a scan 2 km from the office is refused and HR sees why", async ({ page }, testInfo) => {
    const intern = newIntern("Far Scan");

    await signInAsHr(page);
    const internId = await createInternViaApi(page.request, intern, officeToday());
    const camera = path.join(cameraDir, "far-time-in.y4m");
    writeCameraFile(camera, await posterFrame(page, "Time in"));

    await withPhone(testInfo, "Far phone", { cameraFile: camera, jitterMeters: 2_000 }, async (phone) => {
      await finishInternSetup(phone.page, setupLinkFrom(await waitForMail(intern.email)), "Far-pass-2026");
      await phone.page.goto("/scan");
      await expect(phone.page.getByRole("heading", { name: "Take a quick selfie to save Time in" })).toBeVisible();
      await takeFreshFix(phone.context, 2_000);
      await phone.page.getByTestId("confirm-selfie-btn").click();
      await expect(phone.page.getByText("You're outside the office area")).toBeVisible({ timeout: 30_000 });
      await expect(phone.page.getByText("No Time in was recorded.")).toBeVisible();
    });

    await page.goto(`/hr/interns/${internId}`);
    const refused = page.getByRole("region", { name: "Refused scans" });
    await expect(refused).toContainText("Outside office area");
    await expect(refused).toContainText(/\d{4} m · ±12 m/);
  });

  test("a scan off the office Wi-Fi counts, is flagged for HR, and HR marks it checked", async ({ page }, testInfo) => {
    const OFFICE_IP = "203.0.113.7";
    const intern = newIntern("Off Wifi");

    await signInAsHr(page);
    await page.setExtraHTTPHeaders({ "x-real-ip": OFFICE_IP });
    await createInternViaApi(page.request, intern, officeToday());
    const camera = path.join(cameraDir, "off-wifi-time-in.y4m");
    writeCameraFile(camera, await posterFrame(page, "Time in"));

    // HR, at the office, adds the network they are on.
    await page.goto("/hr/setup");
    // A click before the page has loaded its scripts does nothing, so retry until the address is in.
    await expect(async () => {
      await page.getByRole("button", { name: `Add this network (${OFFICE_IP})` }).click({ timeout: 2_000 });
      await expect(page.getByLabel("Office Wi-Fi IP addresses")).toHaveValue(OFFICE_IP, { timeout: 1_000 });
    }).toPass();
    await page.getByRole("button", { name: "Save location" }).click();
    await expect(page.getByText("Saved. New scans use these settings.")).toBeVisible();

    try {
      // The intern scans at the poster, but on mobile data.
      await withPhone(testInfo, "Off Wi-Fi phone", { cameraFile: camera, jitterMeters: 3, clientIp: "198.51.100.9" }, async (phone) => {
        await finishInternSetup(phone.page, setupLinkFrom(await waitForMail(intern.email)), "Wifi-pass-2026");
        await phone.page.goto("/scan");
        await expect(phone.page.getByRole("heading", { name: "Take a quick selfie to save Time in" })).toBeVisible();
        await takeFreshFix(phone.context, 3);
        await phone.page.getByTestId("confirm-selfie-btn").click();
        await expect(phone.page.getByRole("heading", { name: "Time in saved" })).toBeVisible({ timeout: 30_000 });
      });

      // HR sees it in Needs you and opens the session.
      await page.goto("/hr");
      const item = page.getByRole("link", { name: new RegExp(`${intern.name} · flagged scan on`) });
      await expect(item).toContainText("Not on office Wi-Fi");
      await page.goto((await item.getAttribute("href"))!);
      await page.getByRole("button", { name: "Mark checked" }).click();
      await expect(page.getByText("Marked checked.")).toBeVisible();

      await page.goto("/hr");
      await expect(page.getByRole("link", { name: new RegExp(`${intern.name} · flagged scan on`) })).toHaveCount(0);
    } finally {
      // Turn the check off again so other tests are not flagged.
      const reset = await page.request.patch("/api/v1/hr/offices/default", {
        headers: { Origin: APP_ORIGIN },
        data: { radiusM: 60, maxAccuracyM: 25, allowedNetworks: [] },
      });
      expect(reset.status(), await reset.text()).toBe(200);
    }
  });

  test("a poster already in view when the camera opens is read", async ({ page }, testInfo) => {
    const intern = newIntern("Instant Scan");

    await signInAsHr(page);
    await createInternViaApi(page.request, intern, officeToday());
    const camera = path.join(cameraDir, "instant-time-in.y4m");
    writeCameraFile(camera, await posterFrame(page, "Time in"), { posterFromFirstFrame: true });

    await withPhone(testInfo, "Instant phone", { cameraFile: camera, jitterMeters: 2 }, async (phone) => {
      await finishInternSetup(phone.page, setupLinkFrom(await waitForMail(intern.email)), "Instant-pass-2026");
      await phone.page.goto("/scan");
      await expect(phone.page.getByRole("heading", { name: "Take a quick selfie to save Time in" })).toBeVisible();
    });
  });

  test("intern files a correction, HR approves it, and the DTR shows the hours", async ({ page, browser }) => {
    const intern = newIntern("Correction Test");
    const password = "Corr-pass-2026";
    const today = officeToday();
    const day = previousWorkday(today);

    await signInAsHr(page);
    const internId = await createInternViaApi(page.request, intern, addDays(today, -14));

    // The intern asks for a missed day: 09:00 to 17:00.
    const internContext = await browser.newContext({ baseURL: APP_ORIGIN });
    const internPage = await internContext.newPage();
    await finishInternSetup(internPage, setupLinkFrom(await waitForMail(intern.email)), password);
    await internPage.goto(`/corrections/new?date=${day}`);
    await expect(internPage.locator("#corr-date")).toHaveValue(day);
    await expect(internPage.getByText("No scans recorded that day. Add both times.")).toBeVisible();
    await internPage.getByText("Scan or GPS problem").click();
    await internPage.getByLabel("Time in", { exact: true }).fill("09:00");
    await internPage.getByLabel("Time out", { exact: true }).fill("17:00");
    await internPage.getByLabel("Explain what happened").fill("The scanner would not open; my team lead saw me all day.");
    await internPage.getByRole("button", { name: "Send to HR" }).click();
    await expect(internPage.getByRole("heading", { name: "Sent to HR" })).toBeVisible();
    await internContext.close();

    // HR approves it from the review queue. The row's link is followed with a full page load:
    // a client-side (next/link) navigation sometimes never finishes (open bug in docs/known-issues.md).
    await page.goto("/hr/reviews");
    const reviewHref = await page.getByRole("link", { name: intern.name }).first().getAttribute("href");
    expect(reviewHref).toMatch(/^\/hr\/reviews\/[^/?]+$/);
    await page.goto(reviewHref!);
    await page.getByLabel(/Decision note/).fill("Approved: team lead confirmed the full day.");
    await page.getByRole("button", { name: "Approve correction" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Approved." })).toBeVisible();

    // The DTR for that day credits 8 hours less the 1-hour break.
    await page.goto(`/hr/reports?subject=${internId}&period=custom&from=${day}&to=${day}`);
    const stat = (label: string) => page.getByText(label, { exact: true }).locator("..");
    await expect(stat("Credited this period")).toContainText("7h 00m");
    await expect(stat("Days credited")).toContainText(/^Days credited\s*1\s*of 1 workdays$/);
  });

  test("an intern's reply to HR's question updates the status without a reload", async ({ page, browser }) => {
    const intern = newIntern("Reply Test");
    const today = officeToday();
    const day = previousWorkday(today);

    await signInAsHr(page);
    await createInternViaApi(page.request, intern, addDays(today, -14));

    const internContext = await browser.newContext({ baseURL: APP_ORIGIN });
    const internPage = await internContext.newPage();
    await finishInternSetup(internPage, setupLinkFrom(await waitForMail(intern.email)), "Reply-pass-2026");
    await internPage.goto(`/corrections/new?date=${day}`);
    await internPage.getByText("Scan or GPS problem").click();
    await internPage.getByLabel("Time in", { exact: true }).fill("09:00");
    await internPage.getByLabel("Time out", { exact: true }).fill("17:00");
    await internPage.getByLabel("Explain what happened").fill("The scanner would not open at the entrance.");
    await internPage.getByRole("button", { name: "Send to HR" }).click();
    await expect(internPage.getByRole("heading", { name: "Sent to HR" })).toBeVisible();

    // HR asks for more information.
    await page.goto("/hr/reviews");
    const reviewHref = await page.getByRole("link", { name: intern.name }).first().getAttribute("href");
    await page.goto(reviewHref!);
    await page.getByLabel(/Decision note/).fill("Which entrance did you use?");
    await page.getByRole("button", { name: "Ask for more info" }).click();
    await expect(page.getByText(/Sent back to the intern/)).toBeVisible();

    // The intern replies on the request page.
    await internPage.goto("/corrections");
    const requestHref = await internPage
      .locator('a[href^="/corrections/"]:not([href^="/corrections/new"])')
      .first()
      .getAttribute("href");
    await internPage.goto(requestHref!);
    await expect(internPage.getByText("Reply needed")).toBeVisible();
    await internPage.getByLabel("Add details for HR").fill("The main entrance on the ground floor.");
    await internPage.getByRole("button", { name: "Send reply" }).click();

    // The page shows the request is back with HR, without a reload.
    await expect(internPage.getByText("The main entrance on the ground floor.")).toBeVisible();
    await expect(internPage.getByText("Waiting on HR")).toBeVisible();
    await expect(internPage.getByText("Reply needed")).toHaveCount(0);
    await expect(internPage.getByText("HR needs more information.")).toHaveCount(0);
    await internContext.close();
  });

  test("HR deletes an intern with records: they are signed out and gone everywhere", async ({ page, browser }) => {
    const intern = newIntern("Delete Test");
    const password = "Delete-pass-2026";
    const today = officeToday();
    const day = previousWorkday(today);

    await signInAsHr(page);
    const internId = await createInternViaApi(page.request, intern, addDays(today, -14));

    // The intern sets a password and files a correction, so they have records.
    const internContext = await browser.newContext({ baseURL: APP_ORIGIN });
    const internPage = await internContext.newPage();
    await finishInternSetup(internPage, setupLinkFrom(await waitForMail(intern.email)), password);
    await internPage.goto(`/corrections/new?date=${day}`);
    await internPage.getByText("Scan or GPS problem").click();
    await internPage.getByLabel("Time in", { exact: true }).fill("09:00");
    await internPage.getByLabel("Time out", { exact: true }).fill("17:00");
    await internPage.getByLabel("Explain what happened").fill("The scanner was down at the entrance.");
    await internPage.getByRole("button", { name: "Send to HR" }).click();
    await expect(internPage.getByRole("heading", { name: "Sent to HR" })).toBeVisible();

    // HR deletes them from the profile; the button waits for the full name.
    await page.goto(`/hr/interns/${internId}`);
    await page.getByRole("button", { name: "Delete intern" }).click();
    const dialog = page.getByRole("dialog", { name: `Delete ${intern.name}?` });
    const confirm = dialog.getByRole("button", { name: "Delete intern" });
    await dialog.getByLabel(/to confirm/).fill(intern.firstName);
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/to confirm/).fill(intern.name);
    await confirm.click();
    await page.waitForURL(/\/hr\/interns\?notice=deleted$/);
    await expect(page.getByRole("status").filter({ hasText: "Intern deleted." })).toBeVisible();

    // Gone from the directory and the profile.
    await page.goto(`/hr/interns?q=${encodeURIComponent(intern.name)}`);
    await expect(page.getByText(intern.name)).toHaveCount(0);
    expect((await page.request.get(`/api/v1/hr/interns/${internId}`)).status()).toBe(404);

    // The intern's open page is signed out, and the password no longer works.
    await internPage.goto("/dashboard");
    await expect(internPage).toHaveURL(/\/sign-in/);
    await internPage.getByLabel("Email").fill(intern.email);
    await internPage.getByLabel("Password", { exact: true }).fill(password);
    await internPage.getByRole("button", { name: "Sign in" }).click();
    await expect(internPage.locator("#signin-error")).toContainText("don't match");
    await internContext.close();

    // The audit log keeps who deleted whom.
    await page.goto(`/hr/audit?q=${encodeURIComponent(intern.name)}`);
    await expect(page.getByText(`Deleted ${intern.name} and their records`)).toBeVisible();
  });
});
