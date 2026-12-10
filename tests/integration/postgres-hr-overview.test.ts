/**
 * HR Overview against a real PostgreSQL database (`perf/hr-overview`): what it
 * shows, and how many queries it needs. Neon Free is slow per query, so the
 * Overview must not creep back to loading every session or every waiting item.
 *
 * Runs only when TEST_DATABASE_URL points to a migrated throwaway database.
 */

import { randomUUID } from "node:crypto";

import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { officeDateIso } from "@/lib/ui/format";

// Outside Next.js the cross-request caches just call through.
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_INTEGRATION = Boolean(TEST_DB_URL && TEST_DB_URL.trim().length > 0);

const TIME_ZONE = "Asia/Manila";
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Queries the Overview may send in this test. Measured: 24 before `perf/hr-overview`
 * (plus 3 more counts for the page frame's Reviews badge), 16 after (the badge
 * shares the Overview's counts), and 17 after adding the office holidays query.
 * On Vercel the office data, holidays, and hours totals usually come from the
 * 60 s cache, which saves 4 more.
 */
const OVERVIEW_QUERY_LIMIT = 17;

/** Office-local "HH:MM" on an office date, as a UTC instant (Manila is UTC+8, no DST). */
const manila = (dateIso: string, clock: string) => new Date(`${dateIso}T${clock}:00+08:00`);

describe.skipIf(!RUN_INTEGRATION)("PostgreSQL HR Overview", () => {
  const tag = randomUUID().slice(0, 8);
  const todayIso = officeDateIso(new Date(), TIME_ZONE);

  const queries: string[] = [];
  let prisma: (typeof import("@/lib/db"))["prisma"];
  let attendance: typeof import("@/modules/attendance");
  let corrections: typeof import("@/modules/corrections");

  let officeId = "";
  let departmentId = "";
  let policyId = "";
  let checkpointId = "";
  const userIds: string[] = [];
  const internshipIds: string[] = [];

  async function newIntern(label: string, endIso: string | null = "2030-12-31") {
    const user = await prisma.user.create({
      data: {
        email: `${label}-${tag}@example.test`,
        name: `${label} ${tag}`,
        role: "INTERN",
        status: "ACTIVE",
        emailVerified: true,
      },
    });
    const internship = await prisma.internship.create({
      data: {
        internUserId: user.id,
        departmentId,
        officeId,
        requiredMinutes: 29_160,
        startDate: new Date("1999-01-04T00:00:00Z"),
        endDate: endIso ? new Date(`${endIso}T00:00:00Z`) : null,
        status: "ACTIVE",
      },
    });
    userIds.push(user.id);
    internshipIds.push(internship.id);
    return { user, internship };
  }

  async function pendingCorrection(label: string, ageMs: number) {
    const intern = await newIntern(label);
    const dateIso = "2000-02-01";
    await prisma.correctionRequest.create({
      data: {
        internshipId: intern.internship.id,
        clientRequestId: randomUUID(),
        payloadHash: "test",
        attendanceDate: new Date(`${dateIso}T00:00:00Z`),
        proposedTimeInUtc: manila(dateIso, "09:00"),
        proposedTimeOutUtc: manila(dateIso, "17:00"),
        reasonCategory: "OTHER",
        reason: "Forgot to scan",
        submittedAtUtc: new Date(Date.now() - ageMs),
      },
    });
    return intern.user.name;
  }

  /** A session held for review, last changed `ageMs` ago. One per intern (the database allows one unclosed). */
  async function heldSession(label: string, ageMs: number, dateIso: string) {
    const intern = await newIntern(label);
    const session = await prisma.attendanceSession.create({
      data: {
        internshipId: intern.internship.id,
        policyVersionId: policyId,
        attendanceDate: new Date(`${dateIso}T00:00:00Z`),
        effectiveTimeInUtc: manila(dateIso, "09:00"),
        status: "REVIEW",
        timezoneSnapshot: TIME_ZONE,
        departmentIdSnapshot: departmentId,
      },
    });
    await prisma.$executeRaw`UPDATE "attendance_session" SET updated_at = ${new Date(Date.now() - ageMs)} WHERE id = ${session.id}::uuid`;
    return intern.user.name;
  }

  async function completeSession(internshipId: string, dateIso: string, timeIn: string, timeOut: string) {
    await prisma.attendanceSession.create({
      data: {
        internshipId,
        policyVersionId: policyId,
        attendanceDate: new Date(`${dateIso}T00:00:00Z`),
        effectiveTimeInUtc: manila(dateIso, timeIn),
        effectiveTimeOutUtc: manila(dateIso, timeOut),
        status: "COMPLETE",
        timezoneSnapshot: TIME_ZONE,
        departmentIdSnapshot: departmentId,
      },
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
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
    attendance = await import("@/modules/attendance");
    corrections = await import("@/modules/corrections");

    // The oldest office is the one HR screens read, so this one goes first.
    const office = await prisma.office.create({
      data: {
        name: `Overview Office ${tag}`,
        timezone: TIME_ZONE,
        latitude: 14.5547,
        longitude: 121.0244,
        geofenceRadiusMeters: 60,
        maxAccuracyMeters: 25,
        createdAt: new Date("1999-01-01T00:00:00Z"),
      },
    });
    officeId = office.id;
    departmentId = (await prisma.department.create({ data: { name: `Overview Dept ${tag}`, active: true } })).id;
    // 08:00–19:00, a 60 min break between 12:00 and 14:00, 8h cap, Monday to Saturday.
    policyId = (
      await prisma.attendancePolicyVersion.create({
        data: {
          officeId,
          version: 1,
          status: "PUBLISHED",
          effectiveFromUtc: new Date("2000-01-01T00:00:00Z"),
          publishedAtUtc: new Date("2000-01-01T00:00:00Z"),
          scheduleRules: { workdays: [1, 2, 3, 4, 5, 6], windows: [{ startMinutes: 480, endMinutes: 1140 }] },
          breakRules: [{ requiredBreakMinutes: 60, windowStartMinutes: 720, windowEndMinutes: 840, gapCountsTowardBreak: true }],
          creditRules: { roundingMode: "FLOOR", roundingUnitMinutes: 5, dailyCapMinutes: 480 },
        },
      })
    ).id;
    checkpointId = (
      await prisma.qrCheckpoint.create({ data: { officeId, name: "Lobby", action: "TIME_IN", credentialVersion: 1, active: true } })
    ).id;
  });

  afterAll(async () => {
    if (!prisma) return;
    if (internshipIds.length > 0) {
      await prisma.attendanceScan.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.correctionRequest.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.attendanceSession.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.internship.deleteMany({ where: { id: { in: internshipIds } } });
    }
    if (userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (officeId) {
      await prisma.qrCheckpoint.deleteMany({ where: { officeId } });
      await prisma.attendancePolicyVersion.deleteMany({ where: { officeId } });
      await prisma.office.delete({ where: { id: officeId } }).catch(() => undefined);
    }
    if (departmentId) await prisma.department.delete({ where: { id: departmentId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("lists the six oldest waiting items, counts all of them, and keeps hours", async () => {
    // Far older than anything else in the database, so these fill Needs you.
    const base = 9_000 * DAY_MS;
    const c5 = await pendingCorrection("corr-5000", base + 5_000 * DAY_MS);
    const h4 = await heldSession("held-4500", base + 4_500 * DAY_MS, "2000-03-01");
    const c4 = await pendingCorrection("corr-4000", base + 4_000 * DAY_MS);
    const h3 = await heldSession("held-3500", base + 3_500 * DAY_MS, "2000-03-02");
    // Same age in days: corrections come before held sessions, held sessions by date.
    const c3 = await pendingCorrection("corr-3000", base + 3_000 * DAY_MS + 3 * HOUR_MS);
    const heldLaterDate = await heldSession("held-3000-late", base + 3_000 * DAY_MS + 5 * HOUR_MS, "2000-03-09");
    const heldEarlierDate = await heldSession("held-3000-early", base + 3_000 * DAY_MS + 1 * HOUR_MS, "2000-03-03");
    // Younger: counted, not listed.
    await pendingCorrection("corr-2000", base + 2_000 * DAY_MS);
    await heldSession("held-2500", base + 2_500 * DAY_MS, "2000-03-04");

    // Hours: two finished days of 09:00–17:00 (60 min break) are 7h each.
    const worker = await newIntern("hours-worker", "1999-06-01");
    await completeSession(worker.internship.id, "2000-04-03", "09:00", "17:00");
    await completeSession(worker.internship.id, "2000-04-04", "09:00", "17:00");
    const idle = await newIntern("hours-idle", "1999-06-02");

    // Today: the idle intern is in, and their scan is flagged for HR (counted; too young to be listed here).
    const todaySession = await prisma.attendanceSession.create({
      data: {
        internshipId: idle.internship.id,
        policyVersionId: policyId,
        attendanceDate: new Date(`${todayIso}T00:00:00Z`),
        effectiveTimeInUtc: manila(todayIso, "08:30"),
        status: "OPEN",
        timezoneSnapshot: TIME_ZONE,
        departmentIdSnapshot: departmentId,
      },
    });
    await prisma.attendanceScan.create({
      data: {
        internshipId: idle.internship.id,
        checkpointId,
        sessionId: todaySession.id,
        receivedAtUtc: new Date(Date.now() - 2 * HOUR_MS),
        locationEvidence: {},
        validationStatus: "ACCEPTED",
        validationFlags: { needsHrCheck: true, offNetwork: true },
        actionSnapshot: "TIME_IN",
      },
    });

    const waiting = await corrections.countWaitingOnHr();
    queries.length = 0;
    const overview = await attendance.getHrTodayOverview();
    const used = queries.length;

    expect(overview.needsYou.map((item) => item.internName)).toEqual([c5, h4, c4, h3, c3, heldEarlierDate]);
    expect(overview.needsYou.map((item) => item.ageDays)).toEqual([14_000, 13_500, 13_000, 12_500, 12_000, 12_000]);
    expect(overview.needsYou.map((item) => item.internName)).not.toContain(heldLaterDate);
    expect(overview.kpis.waitingOnHr).toBe(waiting);
    expect(overview.kpis.oldestWaitingDays).toBe(14_000);

    const soon = overview.finishingSoon.slice(0, 2);
    expect(soon.map((row) => row.internId)).toEqual([worker.user.id, idle.user.id]);
    expect(soon.map((row) => row.creditedMinutes)).toEqual([840, 0]);
    expect(overview.todayIso).toBe(todayIso);
    expect(overview.officeToday.find((row) => row.internId === idle.user.id)).toEqual({
      internId: idle.user.id,
      name: idle.user.name,
      department: `Overview Dept ${tag}`,
      status: { type: "session", value: "OPEN" },
      time: "08:30",
    });
    expect(overview.kpis.inOffice).toBeGreaterThanOrEqual(1);

    expect(used, `Overview sent ${used} queries:\n${queries.join("\n")}`).toBeLessThanOrEqual(OVERVIEW_QUERY_LIMIT);
  });

  it("reads workdays from the office's policy in effect", async () => {
    // Monday to Saturday, read once with the rest of the cached office data.
    const cache = await import("@/lib/db/cache");
    const office = await cache.getCachedOfficeMetadata();
    expect(office?.id).toBe(officeId);
    expect(office?.workdays).toEqual([1, 2, 3, 4, 5, 6]);

    const workdays = await import("@/lib/db/workdays");
    expect(await workdays.getOfficeWorkdays(officeId)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await workdays.getOfficeWorkdays()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
