import { expect, test } from "@playwright/test";

import { PRIVACY_NOTICE_VERSION } from "../../src/lib/privacy";

import {
  createInternViaApi,
  finishInternSetup,
  newIntern,
  setupLinkFrom,
  signIn,
  signInAsHr,
  waitForMail,
} from "./support/app";
import { APP_ORIGIN, officeToday } from "./support/env";

test.describe("Real mode: accounts and passwords", () => {
  test("signed-out visitors are sent to sign-in and HR APIs refuse them", async ({ page }) => {
    for (const path of ["/hr", "/hr/interns", "/hr/reviews", "/hr/reports", "/hr/setup", "/dashboard", "/scan"]) {
      await page.goto(path);
      await expect(page, `${path} should redirect`).toHaveURL(/\/sign-in(\?|$)/);
    }
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();

    const api = await page.request.get("/api/v1/hr/interns");
    expect(api.status()).toBe(401);
  });

  test("HR invites an intern; the emailed link enforces the 10-character minimum and signs them in", async ({
    page,
    browser,
  }) => {
    const intern = newIntern("Invite Test");

    // HR adds the intern through the dialog.
    await signInAsHr(page);
    await page.goto("/hr/interns");
    await page.getByRole("button", { name: "Add intern" }).click();
    const dialog = page.locator("dialog[open]");
    await dialog.getByLabel("Full name").fill(intern.name);
    await dialog.getByLabel("Email").fill(intern.email);
    await dialog.getByLabel("Department").selectOption("Marketing");
    await dialog.getByLabel("Start date").fill(officeToday());
    await dialog.getByRole("button", { name: "Create and send link" }).click();
    await expect(dialog.getByRole("status")).toContainText(`A setup link is on its way to ${intern.email}`);
    await dialog.getByRole("button", { name: "Done" }).click();

    // The email arrives in the test inbox.
    const mail = await waitForMail(intern.email);
    expect(mail.subject).toBe("Set your Top Realty Attendance password");
    expect(mail.text).toContain("HR has set up your Top Realty intern attendance account.");
    const link = setupLinkFrom(mail);

    const internContext = await browser.newContext({ baseURL: APP_ORIGIN });
    const internPage = await internContext.newPage();
    await internPage.goto(link);
    await expect(internPage.getByRole("heading", { name: `Welcome, ${intern.firstName}` })).toBeVisible();

    // 9 characters: the screen refuses it and names the 10-character rule.
    const nine = "Qx7-mpl2z";
    await internPage.getByLabel("New password", { exact: true }).fill(nine);
    await internPage.getByLabel("Type it again", { exact: true }).fill(nine);
    await internPage.getByRole("checkbox").check();
    await expect(internPage.locator('[data-rule="minLength"]')).toHaveText(/At least 10 characters\s*\(not yet\)/);
    await internPage.getByRole("button", { name: "Save and continue" }).click();
    await expect(internPage.locator("#setpw-error")).toHaveText("Meet all three rules first.");
    await expect(internPage).toHaveURL(/\/set-password\?token=/);

    // The server refuses it too, and the link still works afterwards.
    const token = new URL(link, APP_ORIGIN).searchParams.get("token")!;
    const weak = await internPage.request.post("/api/v1/auth/setup-password", {
      headers: { Origin: APP_ORIGIN },
      data: { token, newPassword: nine, privacyNoticeVersion: PRIVACY_NOTICE_VERSION },
    });
    expect(weak.status()).toBe(400);
    expect(((await weak.json()) as { error: { code: string } }).error.code).toBe("VALIDATION_ERROR");

    // 10 characters saves and signs the intern in.
    const ten = "Qx7-mpl2zR";
    await internPage.getByLabel("New password", { exact: true }).fill(ten);
    await internPage.getByLabel("Type it again", { exact: true }).fill(ten);
    await expect(internPage.locator('[data-rule="minLength"]')).toHaveText(/At least 10 characters\s*\(done\)/);
    await internPage.getByRole("button", { name: "Save and continue" }).click();
    await internPage.waitForURL("**/welcome/camera");
    await internPage.goto("/dashboard");
    await expect(internPage).toHaveURL(/\/dashboard$/);
    await internContext.close();

    // The password works for a normal sign-in on another device.
    const laterContext = await browser.newContext({ baseURL: APP_ORIGIN });
    const laterPage = await laterContext.newPage();
    await signIn(laterPage, intern.email, ten);
    await expect(laterPage).toHaveURL(/\/dashboard$/);
    await laterContext.close();
  });

  test("HR sends a reset link; the page uses reset wording and only the new password works", async ({
    page,
    browser,
  }) => {
    const intern = newIntern("Reset Test");
    const oldPassword = "Old-pass-2026";
    const newPassword = "New-pass-2026";

    await signInAsHr(page);
    const internId = await createInternViaApi(page.request, intern, officeToday());

    const setupContext = await browser.newContext({ baseURL: APP_ORIGIN });
    await finishInternSetup(await setupContext.newPage(), setupLinkFrom(await waitForMail(intern.email)), oldPassword);
    await setupContext.close();

    // HR sends a reset link from the intern's profile.
    await page.goto(`/hr/interns/${internId}`);
    await page.getByRole("button", { name: "Send password reset link" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Link emailed." })).toBeVisible();

    const mail = await waitForMail(intern.email, 2);
    expect(mail.text).toContain("HR sent you a link to choose a new Top Realty Attendance password.");
    const link = setupLinkFrom(mail);

    const resetContext = await browser.newContext({ baseURL: APP_ORIGIN });
    const resetPage = await resetContext.newPage();
    await resetPage.goto(link);
    await expect(resetPage.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
    await expect(resetPage.getByText(`Hi ${intern.firstName}. HR sent you a link to reset your password.`)).toBeVisible();
    await resetPage.getByLabel("New password", { exact: true }).fill(newPassword);
    await resetPage.getByLabel("Type it again", { exact: true }).fill(newPassword);
    await resetPage.getByRole("checkbox").check();
    await resetPage.getByRole("button", { name: "Save new password" }).click();
    await resetPage.waitForURL((url) => !url.pathname.startsWith("/set-password"));

    // The link works once.
    await resetPage.goto(link);
    await expect(resetPage.getByRole("heading", { name: "This link has expired" })).toBeVisible();
    await resetContext.close();

    const signInContext = await browser.newContext({ baseURL: APP_ORIGIN });
    const signInPage = await signInContext.newPage();
    await signInPage.goto("/sign-in");
    await signInPage.getByLabel("Email").fill(intern.email);
    await signInPage.getByLabel("Password", { exact: true }).fill(oldPassword);
    await signInPage.getByRole("button", { name: "Sign in" }).click();
    await expect(signInPage.locator("#signin-error")).toContainText("don't match");

    await signIn(signInPage, intern.email, newPassword);
    await expect(signInPage).toHaveURL(/\/dashboard$/);
    await signInContext.close();
  });
});
