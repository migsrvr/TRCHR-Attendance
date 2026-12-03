import { defineConfig, devices } from "@playwright/test";

import { APP_ORIGIN } from "./tests/e2e-real/support/env";

/**
 * Real-mode browser tests: the production build against a throwaway PostgreSQL
 * database (E2E_REAL_DATABASE_URL), real sign-in, email captured by a local SMTP
 * inbox, Chromium's fake camera and a fixed location. See docs/qa-automation.md.
 *
 *   E2E_REAL_DATABASE_URL=postgresql://... npx playwright test -c playwright.real.config.ts
 */
export default defineConfig({
  testDir: "./tests/e2e-real",
  outputDir: "./test-results/e2e-real",
  globalSetup: "./tests/e2e-real/global-setup.ts",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  // A real-mode failure should be looked at, not retried away.
  retries: 0,
  reporter: process.env.CI
    ? [["list"], ["html", { outputFolder: "playwright-report/e2e-real", open: "never" }]]
    : [["list"]],
  use: {
    baseURL: APP_ORIGIN,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
});
