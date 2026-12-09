/**
 * Hours progress, workday counts and pending correction credit against a real
 * PostgreSQL database (`fix/hours-and-workdays`).
 *
 * Runs only when TEST_DATABASE_URL points to a migrated throwaway database.
 */

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { addDays, datesBetween } from "@/lib/ui/dtr";
import { officeDateIso } from "@/lib/ui/format";

// Overview, DTR and profile read cached office data; outside Next.js the cache just calls through.
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_INTEGRATION = Boolean(TEST_DB_URL && TEST_DB_URL.trim().length > 0);

const TIME_ZONE = "Asia/Manila";
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/** Office-local "HH:MM" on an office date, as a UTC instant (Manila is UTC+8, no DST). */
const manila = (dateIso: string, clock: string) => new Date(`${dateIso}T${clock}:00+08:00`);

describe.skipIf(!RUN_INTEGRATION)("PostgreSQL hours and workdays", () => {
  const tag = randomUUID().slice(0, 8);
  const todayIso = officeDateIso(new Date(), TIME_ZONE);

  let prisma: (typeof import("@/lib/db"))["prisma"];
  let attendance: typeof import("@/modules/attendance");
  let reports: typeof import("@/modules/reports");
  let accounts: typeof import("@/modules/accounts");

  let officeId = "";
  let departmentId = "";
  const userIds: string[] = [];
  const internshipIds: string[] = [];

  async function newIntern(label: string, startIso: string, endIso: string | null) {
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
        startDate: new Date(`${startIso}T00:00:00Z`),
        endDate: endIso ? new Date(`${endIso}T00:00:00Z`) : null,
        status: "ACTIVE",
      },
    });
    userIds.push(user.id);
    internshipIds.push(internship.id);
    return { user, internship };
  }

  function actorFor(intern: Awaited<ReturnType<typeof newIntern>>) {
    return {
      userId: intern.user.id,
      email: intern.user.email,
      name: intern.user.name,
      role: "INTERN" as const,
      status: "ACTIVE" as const,
      sessionId: randomUUID(),
      internship: {
        id: intern.internship.id,
        departmentId,
        departmentName: `Hours Dept ${tag}`,
        officeId,
        officeName: `Hours Office ${tag}`,
        timeZone: TIME_ZONE,
        requiredMinutes: intern.internship.requiredMinutes,
        startDate: intern.internship.startDate,
        endDate: intern.internship.endDate,
        status: intern.internship.status,
        attendanceVersion: intern.internship.attendanceVersion,
      },
    };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.JEV_MODE = "stub";

    prisma = (await import("@/lib/db")).prisma;
    attendance = await import("@/modules/attendance");
    reports = await import("@/modules/reports");
    accounts = await import("@/modules/accounts");

    // The oldest office is the one HR screens read, so this one goes first.
    const office = await prisma.office.create({
      data: {
        name: `Hours Office ${tag}`,
        timezone: TIME_ZONE,
        latitude: 14.5547,
        longitude: 121.0244,
        geofenceRadiusMeters: 60,
        maxAccuracyMeters: 25,
        createdAt: new Date("2000-01-01T00:00:00Z"),
      },
    });
    officeId = office.id;
    departmentId = (await prisma.department.create({ data: { name: `Hours Dept ${tag}`, active: true } })).id;

    // The seeded default: 08:00–19:00, a 60 min break between 12:00 and 14:00, 8h cap. Every day is a workday here.
    await prisma.attendancePolicyVersion.create({
      data: {
        officeId,
        version: 1,
        status: "PUBLISHED",
        effectiveFromUtc: new Date("2025-01-01T00:00:00Z"),
        publishedAtUtc: new Date("2025-01-01T00:00:00Z"),
        scheduleRules: { workdays: EVERY_DAY, windows: [{ startMinutes: 480, endMinutes: 1140 }] },
        breakRules: [{ requiredBreakMinutes: 60, windowStartMinutes: 720, windowEndMinutes: 840, gapCountsTowardBreak: true }],
        creditRules: { roundingMode: "FLOOR", roundingUnitMinutes: 5, dailyCapMinutes: 480 },
      },
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    if (internshipIds.length > 0) {
      await prisma.correctionRequest.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.attendanceSession.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.internship.deleteMany({ where: { id: { in: internshipIds } } });
    }
    if (userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (officeId) {
      await prisma.attendancePolicyVersion.deleteMany({ where: { officeId } });
      await prisma.office.delete({ where: { id: officeId } }).catch(() => undefined);
    }
    if (departmentId) await prisma.department.delete({ where: { id: departmentId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("leaves an intern with no end date out of Behind pace and Finishing soon", async () => {
    const openEnded = await newIntern("open-ended", "2026-01-05", null);
    const overview = await attendance.getHrTodayOverview();

    expect(overview.behindPace.map((row) => row.internId)).not.toContain(openEnded.user.id);
    expect(overview.finishingSoon.map((row) => row.internId)).not.toContain(openEnded.user.id);
    for (const row of [...overview.behindPace, ...overview.finishingSoon]) {
      expect(row.endDateIso).not.toBeNull();
    }
  });

  it("shows both proposed times on a Needs you correction", async () => {
    const intern = await newIntern("both-times", "2026-01-05", "2027-06-30");
    const dateIso = addDays(todayIso, -1);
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
        // Oldest first, so it is among the items listed.
        submittedAtUtc: new Date("2025-01-02T00:00:00Z"),
      },
    });

    const overview = await attendance.getHrTodayOverview();
    const item = overview.needsYou.find((row) => row.internName === intern.user.name);
    expect(item?.detail).toBe("Proposes 09:00–17:00");
  });

  it("counts DTR workdays and rows from the internship start", async () => {
    const startIso = addDays(todayIso, -2);
    const intern = await newIntern("late-start", startIso, null);

    const page = await reports.buildDtrPage({ subject: intern.user.id, period: "custom", from: addDays(todayIso, -10), to: todayIso });

    expect(page.report.kind).toBe("intern");
    if (page.report.kind !== "intern") return;
    expect(page.report.workdays).toBe(3);
    expect(page.report.days.map((day) => day.dateIso).sort()).toEqual(datesBetween(startIso, todayIso));
  });

  it("counts History workdays from the internship start", async () => {
    const startIso = addDays(todayIso, -2);
    const intern = await newIntern("history-start", startIso, null);
    const monthIso = startIso.slice(0, 7);
    const monthEnd = addDays(`${addDays(`${monthIso}-28`, 7).slice(0, 7)}-01`, -1);

    const history = await attendance.getInternHistoryData(actorFor(intern), monthIso);

    expect(history.workdays).toBe(datesBetween(startIso, monthEnd < todayIso ? monthEnd : todayIso).length);
    expect(history.days.every((day) => day.dateIso >= startIso)).toBe(true);
  });

  it("says how much a pending correction could add on the intern profile", async () => {
    const intern = await newIntern("pending-credit", "2026-01-05", "2027-06-30");
    const dateIso = addDays(todayIso, -1);
    await prisma.correctionRequest.create({
      data: {
        internshipId: intern.internship.id,
        clientRequestId: randomUUID(),
        payloadHash: "test",
        attendanceDate: new Date(`${dateIso}T00:00:00Z`),
        proposedTimeInUtc: manila(dateIso, "09:00"),
        proposedTimeOutUtc: manila(dateIso, "17:00"),
        reasonCategory: "OTHER",
        reason: "Phone died",
      },
    });

    const profile = await accounts.getInternProfile(intern.user.id);

    expect(profile?.hours.pendingCorrections).toBe(1);
    expect(profile?.hours.pendingCreditMinutes).toBe(7 * 60);
  });
});
