/**
 * Office Holiday Calendar against a real PostgreSQL database (`feat/holiday-calendar`):
 * CRUD, duplicate 409, idempotent PH presets, audit log entries, and holiday
 * exclusion / worked-holiday credit in History and DTR.
 *
 * Runs only when TEST_DATABASE_URL points to a migrated throwaway database.
 */

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { dtrCsvRows } from "@/lib/ui/dtr-csv";

// Outside Next.js the cross-request caches just call through.
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_INTEGRATION = Boolean(TEST_DB_URL && TEST_DB_URL.trim().length > 0);

const TIME_ZONE = "Asia/Manila";
const manila = (dateIso: string, clock: string) => new Date(`${dateIso}T${clock}:00+08:00`);

describe.skipIf(!RUN_INTEGRATION)("PostgreSQL Office Holiday Calendar", () => {
  const tag = randomUUID().slice(0, 8);
  const correlationId = `corr-holidays-${tag}`;

  let prisma: (typeof import("@/lib/db"))["prisma"];
  let holidays: typeof import("@/modules/holidays");
  let attendance: typeof import("@/modules/attendance");
  let reports: typeof import("@/modules/reports");

  let officeId = "";
  let departmentId = "";
  let policyId = "";
  let hrUserId = "";
  let internUserId = "";
  let internshipId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.JEV_MODE = "stub";

    prisma = (await import("@/lib/db")).prisma;
    holidays = await import("@/modules/holidays");
    attendance = await import("@/modules/attendance");
    reports = await import("@/modules/reports");

    // Oldest office so primary-office reads (DTR, cache) pick this test office.
    const office = await prisma.office.create({
      data: {
        name: `Holidays Office ${tag}`,
        timezone: TIME_ZONE,
        latitude: 14.5547,
        longitude: 121.0244,
        geofenceRadiusMeters: 60,
        maxAccuracyMeters: 25,
        createdAt: new Date("1997-01-01T00:00:00Z"),
      },
    });
    officeId = office.id;

    departmentId = (await prisma.department.create({ data: { name: `Holidays Dept ${tag}`, active: true } })).id;
    policyId = (
      await prisma.attendancePolicyVersion.create({
        data: {
          officeId,
          version: 1,
          status: "PUBLISHED",
          effectiveFromUtc: new Date("1997-01-01T00:00:00Z"),
          publishedAtUtc: new Date("1997-01-01T00:00:00Z"),
          scheduleRules: { workdays: [1, 2, 3, 4, 5], windows: [{ startMinutes: 480, endMinutes: 1140 }] },
          breakRules: [{ requiredBreakMinutes: 60, windowStartMinutes: 720, windowEndMinutes: 840, gapCountsTowardBreak: true }],
          creditRules: { roundingMode: "NONE", roundingUnitMinutes: 1, dailyCapMinutes: 480 },
        },
      })
    ).id;

    hrUserId = (
      await prisma.user.create({
        data: {
          email: `holidays-hr-${tag}@example.test`,
          name: `Holidays HR ${tag}`,
          role: "HR",
          status: "ACTIVE",
          emailVerified: true,
        },
      })
    ).id;

    internUserId = (
      await prisma.user.create({
        data: {
          email: `holidays-intern-${tag}@example.test`,
          name: `Holidays Intern ${tag}`,
          role: "INTERN",
          status: "ACTIVE",
          emailVerified: true,
        },
      })
    ).id;

    internshipId = (
      await prisma.internship.create({
        data: {
          internUserId,
          departmentId,
          officeId,
          requiredMinutes: 29_160,
          startDate: new Date("2025-04-01T00:00:00Z"),
          endDate: new Date("2025-12-31T00:00:00Z"),
          status: "ACTIVE",
        },
      })
    ).id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditEvent.deleteMany({ where: { correlationId } });
    if (internshipId) {
      await prisma.attendanceSession.deleteMany({ where: { internshipId } });
      await prisma.internship.delete({ where: { id: internshipId } }).catch(() => undefined);
    }
    if (officeId) {
      await prisma.holiday.deleteMany({ where: { officeId } });
      await prisma.attendancePolicyVersion.deleteMany({ where: { officeId } });
      await prisma.office.delete({ where: { id: officeId } }).catch(() => undefined);
    }
    if (departmentId) await prisma.department.delete({ where: { id: departmentId } }).catch(() => undefined);
    const userIds = [hrUserId, internUserId].filter(Boolean);
    if (userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("supports holiday CRUD, duplicate 409 conflict, idempotent PH presets, and audit logging", async () => {
    // Create custom holiday on Apr 9, 2025
    const created = await holidays.createHoliday({
      actorId: hrUserId,
      officeId,
      date: "2025-04-09",
      name: "Custom Day of Valor",
      type: "REGULAR",
      correlationId,
    });
    expect(created).toMatchObject({ date: "2025-04-09", name: "Custom Day of Valor", type: "REGULAR" });

    // Duplicate date -> 409 DUPLICATE_HOLIDAY
    await expect(
      holidays.createHoliday({
        actorId: hrUserId,
        officeId,
        date: "2025-04-09",
        name: "Duplicate",
        type: "OFFICE_CLOSURE",
        correlationId,
      }),
    ).rejects.toMatchObject({ status: 409, code: "DUPLICATE_HOLIDAY" });

    // Load 2025 PH presets: Apr 9 is already configured, so 16 added and 1 skipped (custom name preserved)
    const firstLoad = await holidays.loadPhHolidaysForYear({
      actorId: hrUserId,
      officeId,
      year: 2025,
      correlationId,
    });
    expect(firstLoad.added).toBe(16);
    expect(firstLoad.skipped).toBe(1);
    expect(firstLoad.holidays.find((h) => h.date === "2025-04-09")?.name).toBe("Custom Day of Valor");
    expect(firstLoad.holidays.find((h) => h.date === "2025-04-17")?.name).toBe("Maundy Thursday");
    expect(firstLoad.holidays.find((h) => h.date === "2025-04-18")?.name).toBe("Good Friday");

    // Re-running presets is idempotent: 0 added, 17 skipped
    const secondLoad = await holidays.loadPhHolidaysForYear({
      actorId: hrUserId,
      officeId,
      year: 2025,
      correlationId,
    });
    expect(secondLoad.added).toBe(0);
    expect(secondLoad.skipped).toBe(17);

    // Update & delete
    const updated = await holidays.updateHoliday({
      actorId: hrUserId,
      id: created.id,
      date: "2025-04-09",
      name: "Araw ng Kagitingan",
      type: "REGULAR",
      correlationId,
    });
    expect(updated.name).toBe("Araw ng Kagitingan");

    const closure = await holidays.createHoliday({
      actorId: hrUserId,
      officeId,
      date: "2025-04-22",
      name: "Building maintenance",
      type: "OFFICE_CLOSURE",
      correlationId,
    });
    await holidays.deleteHoliday({ actorId: hrUserId, id: closure.id, correlationId });

    const listed = await holidays.listHolidays({ officeId, year: 2025 });
    expect(listed.holidays.some((h) => h.date === "2025-04-22")).toBe(false);

    // Audit entries recorded for all mutations
    const auditActions = (
      await prisma.auditEvent.findMany({
        where: { correlationId },
        select: { action: true },
      })
    ).map((a) => a.action);
    expect(auditActions).toContain("holiday.created");
    expect(auditActions).toContain("holiday.presets_loaded");
    expect(auditActions).toContain("holiday.updated");
    expect(auditActions).toContain("holiday.deleted");
  });

  it("excludes unworked holidays from workdays and still credits hours worked on a holiday in History and DTR", async () => {
    // 2025-04-14 (Mon) to 2025-04-18 (Fri):
    // - Apr 17 (Thu) Maundy Thursday (unworked holiday)
    // - Apr 18 (Fri) Good Friday (worked holiday: 09:00–17:00 = 420m after 60m break)
    // - Apr 14 (Mon) regular worked day (09:00–17:00 = 420m)
    // - Apr 15 (Tue), Apr 16 (Wed) unworked regular workdays -> "none"
    for (const dateIso of ["2025-04-14", "2025-04-18"]) {
      await prisma.attendanceSession.create({
        data: {
          internshipId,
          policyVersionId: policyId,
          attendanceDate: new Date(`${dateIso}T00:00:00Z`),
          effectiveTimeInUtc: manila(dateIso, "09:00"),
          effectiveTimeOutUtc: manila(dateIso, "17:00"),
          status: "COMPLETE",
          timezoneSnapshot: TIME_ZONE,
          departmentIdSnapshot: departmentId,
        },
      });
    }

    const dtr = await reports.buildDtrPage({
      subject: internUserId,
      period: "custom",
      from: "2025-04-14",
      to: "2025-04-18",
    });
    if (dtr.report.kind !== "intern") throw new Error("expected intern DTR");

    // 5 weekdays minus 2 holidays (Maundy Thu + Good Fri) = 3 workdays
    expect(dtr.report.workdays).toBe(3);
    expect(dtr.report.creditedMinutes).toBe(840);

    const thu = dtr.report.days.find((d) => d.dateIso === "2025-04-17");
    expect(thu).toMatchObject({
      state: "holiday",
      creditedMinutes: 0,
      holidayName: "Maundy Thursday",
      holidayType: "REGULAR",
    });

    const fri = dtr.report.days.find((d) => d.dateIso === "2025-04-18");
    expect(fri).toMatchObject({
      state: "credited",
      creditedMinutes: 420,
      holidayName: "Good Friday",
    });
    expect(fri?.note).toContain("Holiday: Good Friday");

    const csv = dtrCsvRows(dtr);
    expect(csv.find((r) => r[0] === "2025-04-17")?.[6]).toBe("Holiday");
    expect(csv.find((r) => r[0] === "2025-04-18")?.[6]).toBe("Credited");
    expect(csv.find((r) => r[0] === "2025-04-18")?.[7]).toContain("Holiday: Good Friday");

    // Intern History for April 2025
    const history = await attendance.getInternHistoryData(
      {
        userId: internUserId,
        sessionId: "test-session",
        email: `holidays-intern-${tag}@example.test`,
        name: `Holidays Intern ${tag}`,
        role: "INTERN",
        status: "ACTIVE",
        internship: {
          id: internshipId,
          officeId,
          officeName: `Holidays Office ${tag}`,
          departmentId,
          departmentName: `Holidays Dept ${tag}`,
          timeZone: TIME_ZONE,
          requiredMinutes: 29_160,
          startDate: new Date("2025-04-01T00:00:00Z"),
          endDate: new Date("2025-12-31T00:00:00Z"),
          status: "ACTIVE",
          attendanceVersion: 1,
        },
      },
      "2025-04",
    );

    const histThu = history.days.find((d) => d.dateIso === "2025-04-17");
    expect(histThu).toMatchObject({
      kind: "holiday",
      creditedMinutes: null,
      holidayName: "Maundy Thursday",
      holidayType: "REGULAR",
    });
    const histFri = history.days.find((d) => d.dateIso === "2025-04-18");
    expect(histFri).toMatchObject({
      kind: "complete",
      creditedMinutes: 420,
      holidayName: "Good Friday",
    });
    // April 2025 has 22 Mon–Fri weekdays minus 3 weekday holidays (Apr 9, Apr 17, Apr 18) = 19 workdays
    expect(history.workdays).toBe(19);
  });
});
