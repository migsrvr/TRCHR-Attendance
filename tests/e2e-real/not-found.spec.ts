import { expect, test } from "@playwright/test";

import { signInAsHr } from "./support/app";
import { APP_ORIGIN } from "./support/env";

test.describe("Real mode: malformed ids", () => {
  test("a malformed id is not found, not a server error; signed out still gets 401", async ({ page, playwright }) => {
    await signInAsHr(page);

    // The page shows "not found" instead of the error screen.
    await page.goto("/hr/interns/not-a-uuid");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);

    // The API answers 404 with the usual error envelope.
    const res = await page.request.get("/api/v1/hr/interns/not-a-uuid");
    expect(res.status()).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND", retryable: false, correlationId: expect.any(String) } });

    // The sign-in check still comes first.
    const signedOut = await playwright.request.newContext({ baseURL: APP_ORIGIN });
    const anonymous = await signedOut.get("/api/v1/hr/interns/not-a-uuid");
    expect(anonymous.status()).toBe(401);
    expect(await anonymous.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
    await signedOut.dispose();
  });
});
