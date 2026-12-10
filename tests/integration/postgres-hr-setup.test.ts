/**
 * HR Setup pages against a real PostgreSQL database (`perf/setup-pages`): what
 * Office and QR, Policies, Departments and the HR and IT team show, and how many
 * queries each needs. Neon Free is slow per query, so these must not creep back
 * to looking up the office first or loading every internship.
 *
 * Runs only when TEST_DATABASE_URL points to a migrated throwaway database.
 */

import { randomUUID } from "node:crypto";

import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Outside Next.js the cross-request caches just call through.
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

// On Vercel the office data usually comes from the 60 s cache. Keep it after the
// first read here too, so the counts below are what a page load sends then.
vi.mock("@/lib/db/cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/cache")>();
  let office: Awaited<ReturnType<typeof actual.getCachedOfficeMetadata>> | undefined;
  return {
    ...actual,
    getCachedOfficeMetadata: async () => (office ??= await actual.getCachedOfficeMetadata()),
  };
});

// The page frame reads the signed-in person; here it is a fixed HR account.
const staff = { userId: "", role: "HR" as const, name: "Setup HR", status: "ACTIVE" as const };
vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  isMockModeEnabled: () => false,
  requirePageStaff: async () => staff,
}));

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_INTEGRATION = Boolean(TEST_DB_URL && TEST_DB_URL.trim().length > 0);

const TIME_ZONE = "Asia/Manila";

/**
 * Queries each read may send in this test, with the office cache warm as on Vercel.
 * Measured before `perf/setup-pages` -> after:
 * - page frame: 3 -> 3 (the three Reviews badge counts, sent together; not cached
 *   across requests, so the badge is never out of date)
 * - Office and QR: 4 -> 4, but one round trip instead of two (the office id comes
 *   from the cache, so the office row is read together with the rest)
 * - Policies: 2 -> 1 (office id and time zone from the cache)
 * - Departments: 4 in three round trips -> 2 in one (counted in the database
 *   instead of loading every internship and intern)
 * - HR and IT team: 3 in two round trips -> 2 in one
 */
const QUERY_LIMITS = {
  shell: 3,
  officeSetup: 4,
  policies: 1,
  holidays: 1,
  departments: 2,
  team: 2,
} as const;

describe.skipIf(!RUN_INTEGRATION)("PostgreSQL HR Setup pages", () => {
  const tag = randomUUID().slice(0, 8);

  const queries: string[] = [];
  let prisma: (typeof import("@/lib/db"))["prisma"];
  let offices: typeof import("@/modules/offices");
  let accounts: typeof import("@/modules/accounts");
  let holidays: typeof import("@/modules/holidays");
  let hrQueries: typeof import("@/lib/ui/queries/hr");

  let officeId = "";
  let policyId = "";
  const departmentIds: string[] = [];
  const userIds: string[] = [];
  const internshipIds: string[] = [];

  /** Runs `read` and returns its result with the queries it sent. */
  async function counted<T>(read: () => Promise<T>): Promise<{ result: T; used: number; sent: string }> {
    queries.length = 0;
    const result = await read();
    return { result, used: queries.length, sent: queries.join("\n") };
  }

  async function newUser(label: string, role: "INTERN" | "HR" | "IT", status: "PENDING" | "ACTIVE" | "DISABLED") {
    const user = await prisma.user.create({
      data: { email: `${label}-${tag}@example.test`, name: `${label} ${tag}`, role, status, emailVerified: true },
    });
    userIds.push(user.id);
    return user;
  }

  async function newInternship(
    departmentId: string,
    label: string,
    internStatus: "PENDING" | "ACTIVE" | "DISABLED",
    status: "ACTIVE" | "COMPLETED" | "CANCELLED",
  ) {
    const intern = await newUser(label, "INTERN", internStatus);
    const internship = await prisma.internship.create({
      data: {
        internUserId: intern.id,
        departmentId,
        officeId,
        requiredMinutes: 29_160,
        startDate: new Date("1998-02-02T00:00:00Z"),
        endDate: new Date("2030-12-31T00:00:00Z"),
        status,
      },
    });
    internshipIds.push(internship.id);
    return internship;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.QR_SIGNING_KEYS_JSON = "";
    process.env.JEV_MODE = "stub";

    // The app reuses a client found on globalThis; this one records every query.
    const logged = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
      log: [{ emit: "event", level: "query" }],
    });
    logged.$on("query", (event) => {
      queries.push(event.query);
    });
    (globalThis as unknown as { prisma?: unknown }).prisma = logged;

    prisma = (await import("@/lib/db")).prisma;
    expect(prisma).toBe(logged);
    offices = await import("@/modules/offices");
    accounts = await import("@/modules/accounts");
    holidays = await import("@/modules/holidays");
    hrQueries = await import("@/lib/ui/queries/hr");

    // The oldest office is the one HR screens read, so this one goes first.
    officeId = (
      await prisma.office.create({
        data: {
          name: `Setup Pages Office ${tag}`,
          timezone: TIME_ZONE,
          latitude: 14.5547,
          longitude: 121.0244,
          geofenceRadiusMeters: 60,
          maxAccuracyMeters: 25,
          createdAt: new Date("1998-01-01T00:00:00Z"),
        },
      })
    ).id;
    const rules = {
      scheduleRules: { workdays: [1, 2, 3, 4, 5, 6], windows: [{ startMinutes: 480, endMinutes: 1140 }] },
      breakRules: [{ requiredBreakMinutes: 60, windowStartMinutes: 720, windowEndMinutes: 840, gapCountsTowardBreak: true }],
      creditRules: { roundingMode: "FLOOR", roundingUnitMinutes: 5, dailyCapMinutes: 480 },
    };
    policyId = (
      await prisma.attendancePolicyVersion.create({
        data: {
          officeId,
          version: 1,
          status: "PUBLISHED",
          effectiveFromUtc: new Date("1998-01-01T00:00:00Z"),
          publishedAtUtc: new Date("1998-01-01T00:00:00Z"),
          ...rules,
        },
      })
    ).id;
    await prisma.attendancePolicyVersion.create({
      data: { officeId, version: 2, status: "DRAFT", effectiveFromUtc: new Date("2040-01-01T00:00:00Z"), copiedFromVersion: 1, ...rules },
    });
    await prisma.qrCheckpoint.create({ data: { officeId, name: "Lobby in", action: "TIME_IN", credentialVersion: 1, active: true } });
    await prisma.qrCheckpoint.create({ data: { officeId, name: "Lobby out", action: "TIME_OUT", credentialVersion: 1, active: true } });

    for (const [name, active] of [
      [`Setup Dept A ${tag}`, true],
      [`Setup Dept B ${tag}`, true],
      [`Setup Dept C ${tag}`, false],
    ] as const) {
      const department = await prisma.department.create({
        data: { name, active, deactivatedAtUtc: active ? null : new Date("2001-03-04T20:00:00Z") },
      });
      departmentIds.push(department.id);
    }
    const [deptA, , deptC] = departmentIds as [string, string, string];

    // Department A: two working, one setting up, one finished; a disabled intern and a cancelled internship do not count.
    const working = await newInternship(deptA, "working-1", "ACTIVE", "ACTIVE");
    await newInternship(deptA, "working-2", "ACTIVE", "ACTIVE");
    await newInternship(deptA, "setting-up", "PENDING", "ACTIVE");
    await newInternship(deptA, "finished-a", "ACTIVE", "COMPLETED");
    await newInternship(deptA, "disabled", "DISABLED", "ACTIVE");
    await newInternship(deptA, "cancelled", "ACTIVE", "CANCELLED");
    // Department C (inactive): one finished.
    await newInternship(deptC, "finished-c", "DISABLED", "COMPLETED");

    // Three days under policy 1.
    for (const day of ["1998-03-02", "1998-03-03", "1998-03-04"]) {
      await prisma.attendanceSession.create({
        data: {
          internshipId: working.id,
          policyVersionId: policyId,
          attendanceDate: new Date(`${day}T00:00:00Z`),
          effectiveTimeInUtc: new Date(`${day}T01:00:00Z`),
          effectiveTimeOutUtc: new Date(`${day}T09:00:00Z`),
          status: "COMPLETE",
          timezoneSnapshot: TIME_ZONE,
          departmentIdSnapshot: deptA,
        },
      });
    }

    staff.userId = (await newUser("setup-hr", "HR", "ACTIVE")).id;
    await newUser("setup-it", "IT", "PENDING");

    // Warm the office cache, as an earlier page load would have.
    const cache = await import("@/lib/db/cache");
    expect((await cache.getCachedOfficeMetadata())?.id).toBe(officeId);
  });

  afterAll(async () => {
    if (!prisma) return;
    if (internshipIds.length > 0) {
      await prisma.attendanceSession.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.internship.deleteMany({ where: { id: { in: internshipIds } } });
    }
    if (userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (officeId) {
      await prisma.holiday.deleteMany({ where: { officeId } });
      await prisma.qrCheckpoint.deleteMany({ where: { officeId } });
      await prisma.attendancePolicyVersion.deleteMany({ where: { officeId } });
      await prisma.office.delete({ where: { id: officeId } }).catch(() => undefined);
    }
    if (departmentIds.length > 0) await prisma.department.deleteMany({ where: { id: { in: departmentIds } } });
    await prisma.$disconnect();
  });

  it("page frame: Reviews badge and office label", async () => {
    const { result, used, sent } = await counted(() => hrQueries.getHrShell());
    expect(result.officeLabel).toBe(`Setup Pages Office ${tag} · ${TIME_ZONE}`);
    expect(result.identity.name).toBe("Setup HR");
    expect(used, `Page frame sent ${used} queries:\n${sent}`).toBeLessThanOrEqual(QUERY_LIMITS.shell);
  });

  it("Office and QR: office, policies with their session counts, checkpoints", async () => {
    const { result, used, sent } = await counted(() => offices.getOfficeSetup());
    expect(result.officeId).toBe(officeId);
    expect(result.office.timeZone).toBe(TIME_ZONE);
    expect(result.office.pinLabel).toBe("14.554700, 121.024400");
    expect(result.office.settingsVersion).toBe(1);
    expect(result.office.allowedNetworks).toEqual([]);
    expect(result.schemaBehind).toBe(false);
    expect(result.activePolicy.version).toBe(1);
    expect(result.activePolicy.sessionsUsing).toBe(3);
    expect(result.policies.map((p) => p.version)).toEqual([1]);
    expect(result.checkpoints.map((cp) => [cp.name, cp.action])).toEqual([
      ["Lobby in", "IN"],
      ["Lobby out", "OUT"],
    ]);
    expect(used, `Office and QR sent ${used} queries:\n${sent}`).toBeLessThanOrEqual(QUERY_LIMITS.officeSetup);
    // The office id comes from the cache: no first query to find the oldest office.
    expect(sent).not.toMatch(/ORDER BY "public"\."office"\."created_at"/);

    // The same with the office named.
    const named = await offices.getOfficeSetup(officeId);
    expect(named).toEqual(result);
  });

  it("Policies: every version with its session count", async () => {
    const { result, used, sent } = await counted(() => offices.listPolicyVersions());
    expect(result.officeId).toBe(officeId);
    expect(result.timeZone).toBe(TIME_ZONE);
    expect(result.versions.map((v) => [v.version, v.state, v.sessionsUsing])).toEqual([
      [2, "DRAFT", 0],
      [1, "ACTIVE", 3],
    ]);
    expect(result.selected.version).toBe(2);
    expect(result.base?.version).toBe(1);
    expect(used, `Policies sent ${used} queries:\n${sent}`).toBeLessThanOrEqual(QUERY_LIMITS.policies);

    expect((await offices.listPolicyVersions(1, officeId)).selected.version).toBe(1);
    await expect(offices.listPolicyVersions(undefined, randomUUID())).rejects.toMatchObject({ code: "OFFICE_NOT_FOUND" });
  });

  it("Departments: intern counts, active first, then by name", async () => {
    const { result, used, sent } = await counted(() => accounts.listDepartments());
    const mine = result.filter((row) => departmentIds.includes(row.id));
    expect(mine).toEqual([
      {
        id: departmentIds[0],
        name: `Setup Dept A ${tag}`,
        activeInterns: 2,
        settingUp: 1,
        finished: 1,
        status: { type: "department", value: "ACTIVE" },
        inactiveSinceIso: undefined,
      },
      {
        id: departmentIds[1],
        name: `Setup Dept B ${tag}`,
        activeInterns: 0,
        settingUp: 0,
        finished: 0,
        status: { type: "department", value: "ACTIVE" },
        inactiveSinceIso: undefined,
      },
      {
        id: departmentIds[2],
        name: `Setup Dept C ${tag}`,
        activeInterns: 0,
        settingUp: 0,
        finished: 1,
        status: { type: "department", value: "INACTIVE" },
        // 20:00 UTC is the next morning in Manila.
        inactiveSinceIso: "2001-03-05",
      },
    ]);
    // Active departments all come before inactive ones.
    const firstInactive = result.findIndex((row) => row.status.value === "INACTIVE");
    if (firstInactive >= 0) expect(result.slice(firstInactive).every((row) => row.status.value === "INACTIVE")).toBe(true);
    expect(used, `Departments sent ${used} queries:\n${sent}`).toBeLessThanOrEqual(QUERY_LIMITS.departments);
  });

  it("HR and IT team: staff accounts", async () => {
    const { result, used, sent } = await counted(() => accounts.listHrUsers({ userId: staff.userId, role: "HR" }));
    const hr = result.users.find((row) => row.id === staff.userId);
    expect(hr).toMatchObject({ name: `setup-hr ${tag}`, role: "HR", status: "ACTIVE", isCurrentUser: true });
    expect(result.users.find((row) => row.name === `setup-it ${tag}`)).toMatchObject({ role: "IT", canManage: false });
    expect(result.users.some((row) => row.name.startsWith("working-1"))).toBe(false);
    expect(used, `HR and IT team sent ${used} queries:\n${sent}`).toBeLessThanOrEqual(QUERY_LIMITS.team);
  });

  it("Holidays: lists office holidays in one query using the cached office", async () => {
    await prisma.holiday.create({
      data: { officeId, date: new Date("2026-06-12T00:00:00Z"), name: "Independence Day", type: "REGULAR" },
    });
    const { result, used, sent } = await counted(() => holidays.listHolidays());
    expect(result.officeId).toBe(officeId);
    expect(result.holidays).toEqual([
      expect.objectContaining({ date: "2026-06-12", name: "Independence Day", type: "REGULAR" }),
    ]);
    expect(used, `Holidays sent ${used} queries:\n${sent}`).toBeLessThanOrEqual(QUERY_LIMITS.holidays);
  });
});
