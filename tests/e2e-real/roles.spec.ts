import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { newIntern, setupLinkFrom, signInAsHr, waitForMail } from "./support/app";
import { APP_ORIGIN } from "./support/env";

test.describe("Real mode: IT role", () => {
  // Needs a database with no IT account yet (the CI database is fresh each run).
  test("HR invites the first IT account; IT sees HR pages but only manages accounts", async ({ page, browser }) => {
    const itPerson = newIntern("IT Admin");
    const password = "It-pass-2026-check";
    const origin = { headers: { Origin: APP_ORIGIN } };

    // HR invites IT from the team page.
    await signInAsHr(page);
    await page.goto("/hr/setup/team");
    await page.getByRole("button", { name: "Add HR or IT user" }).click();
    const dialog = page.getByRole("dialog", { name: "Add HR or IT user" });
    await dialog.getByLabel("Full name").fill(itPerson.name);
    await dialog.getByRole("radio", { name: /^IT/ }).check();
    await dialog.getByLabel("Work email").fill(itPerson.email);
    await dialog.getByRole("button", { name: "Create and send link" }).click();
    await expect(page.getByRole("status").filter({ hasText: `Invited ${itPerson.name}` })).toBeVisible();

    // IT chooses a password from the email and lands on the HR pages.
    const itContext = await browser.newContext({ baseURL: APP_ORIGIN });
    const itPage = await itContext.newPage();
    await itPage.goto(setupLinkFrom(await waitForMail(itPerson.email)));
    await itPage.getByLabel("New password", { exact: true }).fill(password);
    await itPage.getByLabel("Type it again", { exact: true }).fill(password);
    await itPage.getByRole("button", { name: "Save password and sign in" }).click();
    await itPage.waitForURL((url) => url.pathname === "/hr" || url.pathname === "/sign-in");
    if (new URL(itPage.url()).pathname === "/sign-in") {
      await itPage.getByLabel("Email").fill(itPerson.email);
      await itPage.getByLabel("Password", { exact: true }).fill(password);
      await itPage.getByRole("button", { name: "Sign in" }).click();
      await itPage.waitForURL(/\/hr$/);
    }

    // IT reads interns, DTR and the audit log.
    await itPage.goto("/hr/interns");
    await expect(itPage.getByRole("heading", { name: "Intern directory" })).toBeVisible();
    await itPage.goto("/hr/reports");
    await expect(itPage.getByRole("heading", { name: "Daily time records" })).toBeVisible();
    await itPage.goto(`/hr/audit?q=${encodeURIComponent(itPerson.name)}`);
    await expect(itPage.getByText(`Invited IT user ${itPerson.name}`)).toBeVisible();
    await itPage.goto("/hr/setup/departments");
    await expect(itPage.getByText("View only. Only HR can change")).toBeVisible();
    await expect(itPage.getByRole("heading", { name: "Add department" })).toHaveCount(0);

    // The server refuses reviews, setup changes and photos to IT.
    const someId = randomUUID();
    expect((await itPage.request.post(`/api/v1/hr/corrections/${someId}/reviews`, { ...origin, data: {} })).status()).toBe(403);
    expect((await itPage.request.post("/api/v1/hr/departments", { ...origin, data: { name: "IT test" } })).status()).toBe(403);
    expect((await itPage.request.get(`/api/v1/hr/scans/${someId}/photo?kind=selfie`)).status()).toBe(403);

    // IT manages HR accounts: invite one, disable it, turn it back on.
    const hrPerson = newIntern("HR Helper");
    const invited = await itPage.request.post("/api/v1/hr/users", {
      ...origin,
      data: { name: hrPerson.name, email: hrPerson.email, role: "HR" },
    });
    expect(invited.status(), await invited.text()).toBe(201);
    const hrId = ((await invited.json()) as { id: string }).id;
    const setHr = (status: string) => itPage.request.post(`/api/v1/hr/users/${hrId}/status`, { ...origin, data: { status } });
    expect((await setHr("DISABLED")).status()).toBe(200);
    expect((await setHr("ACTIVE")).status()).toBe(200);

    // HR cannot switch IT off, and sees the IT row without actions.
    const team = (await (await page.request.get("/api/v1/hr/users")).json()) as {
      users: { id: string; email: string; role: string; canManage: boolean }[];
    };
    const itRow = team.users.find((user) => user.email === itPerson.email)!;
    expect(itRow).toMatchObject({ role: "IT", canManage: false });
    const refused = await page.request.post(`/api/v1/hr/users/${itRow.id}/status`, { ...origin, data: { status: "DISABLED" } });
    expect(refused.status()).toBe(403);
    await page.goto("/hr/setup/team");
    await expect(page.getByRole("row", { name: new RegExp(itPerson.name) })).toContainText("Managed by IT");

    await itContext.close();
  });
});
