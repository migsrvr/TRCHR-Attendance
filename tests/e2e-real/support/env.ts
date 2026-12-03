/**
 * Settings shared by the real-mode Playwright config, its global setup and the tests.
 *
 * Real mode runs the built app (`next build` + `next start`) against a throwaway
 * PostgreSQL database, with real sign-in and real email sent to a local SMTP
 * capture. Nothing here may point at a live service.
 */

export const APP_PORT = Number(process.env.E2E_REAL_PORT || 3200);
export const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
export const SMTP_PORT = Number(process.env.E2E_REAL_SMTP_PORT || 2525);
export const MAIL_API_PORT = Number(process.env.E2E_REAL_MAIL_API_PORT || 2526);
export const MAIL_API = `http://127.0.0.1:${MAIL_API_PORT}`;

/** The seeded office pin (BOOTSTRAP_OFFICE_LAT/LNG); scans are made from here. */
export const OFFICE = { latitude: 14.554729, longitude: 121.024445, timeZone: "Asia/Manila" } as const;

export const HR_EMAIL = "hr.e2e@example.test";
export const HR_NAME = "E2E HR";
export const DEPARTMENT = "Marketing";

/** The HR password is made per run by the global setup and handed to the tests here. */
export function hrPassword(): string {
  const value = process.env.E2E_REAL_HR_PASSWORD;
  if (!value) throw new Error("E2E_REAL_HR_PASSWORD is not set: run through playwright.real.config.ts");
  return value;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * The database the run may write to. It must be on this machine (a CI service
 * container counts), so a stray production URL can never be migrated or seeded.
 */
export function realDatabaseUrl(): string {
  const raw = process.env.E2E_REAL_DATABASE_URL?.trim();
  if (!raw) {
    throw new Error(
      "Set E2E_REAL_DATABASE_URL to an empty throwaway PostgreSQL database on this machine, " +
        "e.g. postgresql://postgres:postgres@127.0.0.1:5432/trchr_e2e?schema=public",
    );
  }
  const host = new URL(raw).hostname;
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`E2E_REAL_DATABASE_URL must point at localhost, not ${host}`);
  }
  return raw;
}

/** Today's date at the office, YYYY-MM-DD. */
export function officeToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: OFFICE.timeZone }).format(now);
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The latest Monday–Friday strictly before `iso` (the seeded policy's workdays). */
export function previousWorkday(iso: string): string {
  let day = addDays(iso, -1);
  while ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) day = addDays(day, -1);
  return day;
}
