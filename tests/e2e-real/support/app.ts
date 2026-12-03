/**
 * Helpers for the real-mode tests: sign-in, inbox reads, and HR actions.
 */

import { randomUUID } from "node:crypto";

import { expect, type APIRequestContext, type Page } from "@playwright/test";

import type { CapturedMail } from "./mail-capture";
import { APP_ORIGIN, DEPARTMENT, HR_EMAIL, MAIL_API, hrPassword } from "./env";

/** A fresh, unique intern for one test. */
export function newIntern(label: string) {
  const tag = randomUUID().slice(0, 8);
  return {
    name: `${label} ${tag}`,
    firstName: label.split(" ")[0] ?? label,
    email: `${label.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${tag}@example.test`,
  };
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

export async function signInAsHr(page: Page) {
  await signIn(page, HR_EMAIL, hrPassword());
  await expect(page).toHaveURL(/\/hr$/);
}

/** Mail the test inbox received for this address, oldest first. */
export async function listMail(to: string): Promise<CapturedMail[]> {
  const response = await fetch(`${MAIL_API}/messages?to=${encodeURIComponent(to.toLowerCase())}`);
  if (!response.ok) throw new Error(`test inbox answered ${response.status}`);
  return (await response.json()) as CapturedMail[];
}

/** Waits for message number `count` (1-based) to this address and returns it. */
export async function waitForMail(to: string, count = 1, timeoutMs = 20_000): Promise<CapturedMail> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const mail = await listMail(to);
    const found = mail[count - 1];
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`no email #${count} to ${to} within ${timeoutMs} ms (got ${mail.length})`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** The set-password link in a setup or reset email, as a path on the test app. */
export function setupLinkFrom(mail: CapturedMail): string {
  const match = mail.text.match(/https?:\/\/\S+\/set-password\?token=\S+/);
  if (!match) throw new Error(`no set-password link in email "${mail.subject}":\n${mail.text}`);
  const url = new URL(match[0]);
  expect(url.origin, "setup links must point at this app").toBe(APP_ORIGIN);
  return `${url.pathname}${url.search}`;
}

/**
 * HR creates an intern through the same API the Add intern dialog calls.
 * `request` must carry the HR session (page.request of a signed-in page).
 */
export async function createInternViaApi(
  request: APIRequestContext,
  intern: { name: string; email: string },
  startDate: string,
): Promise<string> {
  const response = await request.post("/api/v1/hr/interns", {
    headers: { Origin: APP_ORIGIN },
    data: {
      clientRequestId: randomUUID(),
      name: intern.name,
      email: intern.email,
      department: DEPARTMENT,
      requiredMinutes: 486 * 60,
      startDate,
      endDate: null,
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  const body = (await response.json()) as { id: string; emailSent?: boolean };
  expect(body.emailSent).not.toBe(false);
  return body.id;
}

/** Opens a setup link and saves a password as a new intern (privacy box ticked). */
export async function finishInternSetup(page: Page, link: string, password: string) {
  await page.goto(link);
  await expect(page.getByRole("heading", { name: /^Welcome,/ })).toBeVisible();
  await page.getByLabel("New password", { exact: true }).fill(password);
  await page.getByLabel("Type it again", { exact: true }).fill(password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL("**/welcome/camera");
}
