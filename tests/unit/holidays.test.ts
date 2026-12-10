import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => {
  const tx = {
    office: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    holiday: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    auditEvent: {
      create: vi.fn(),
    },
  };
  return {
    ...tx,
    $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
  };
});

const authMock = vi.hoisted(() => ({
  requireApiCan: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth/session", () => authMock);

import {
  DELETE as deleteHolidayRoute,
  PATCH as patchHolidayRoute,
} from "@/app/api/v1/hr/holidays/[id]/route";
import { POST as loadPresetsRoute } from "@/app/api/v1/hr/holidays/presets/route";
import { GET as listHolidaysRoute, POST as createHolidayRoute } from "@/app/api/v1/hr/holidays/route";
import { getCachedOfficeHolidays } from "@/lib/db/cache";
import { getPhHolidayPresets, HOLIDAY_TYPE_LABELS } from "@/lib/holidays/ph-presets";
import {
  formatAuditAction,
  formatAuditFieldValue,
  formatAuditResourceType,
} from "@/lib/ui/audit-format";
import { isWorkday, workdaysBetween, workdaysSoFar } from "@/lib/ui/dtr";
import { paceDeltaMinutes } from "@/lib/ui/hours";
import {
  createHoliday,
  deleteHoliday,
  listHolidays,
  loadPhHolidaysForYear,
  updateHoliday,
} from "@/modules/holidays";

const OFFICE = { id: "11111111-1111-4111-8111-111111111111", name: "Top Realty HQ", timezone: "Asia/Manila" };
const ACTOR = "22222222-2222-4222-8222-222222222222";
const CORR = "corr-holiday-test";

function knownPrismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError(`Prisma ${code}`, { code, clientVersion: "6" });
}

describe("Philippine holiday presets", () => {
  it("computes accurate movable and fixed holidays for 2025, 2026, and 2027", () => {
    const byDate = (year: number) => new Map(getPhHolidayPresets(year).map((h) => [h.date, h]));

    // 2025: Easter Sunday Apr 20 -> Maundy Thu Apr 17, Good Fri Apr 18, Black Sat Apr 19; National Heroes Mon Aug 25
    const y2025 = byDate(2025);
    expect(y2025.get("2025-01-01")).toEqual({ date: "2025-01-01", name: "New Year's Day", type: "REGULAR" });
    expect(y2025.get("2025-04-09")).toEqual({ date: "2025-04-09", name: "Araw ng Kagitingan", type: "REGULAR" });
    expect(y2025.get("2025-04-17")).toEqual({ date: "2025-04-17", name: "Maundy Thursday", type: "REGULAR" });
    expect(y2025.get("2025-04-18")).toEqual({ date: "2025-04-18", name: "Good Friday", type: "REGULAR" });
    expect(y2025.get("2025-04-19")).toEqual({ date: "2025-04-19", name: "Black Saturday", type: "SPECIAL_NON_WORKING" });
    expect(y2025.get("2025-08-25")).toEqual({ date: "2025-08-25", name: "National Heroes Day", type: "REGULAR" });
    expect(y2025.get("2025-12-30")).toEqual({ date: "2025-12-30", name: "Rizal Day", type: "REGULAR" });
    expect(y2025.get("2025-12-31")).toEqual({ date: "2025-12-31", name: "Last Day of the Year", type: "SPECIAL_NON_WORKING" });

    // 2026: Easter Sunday Apr 5 -> Maundy Thu Apr 2, Good Fri Apr 3, Black Sat Apr 4; National Heroes Mon Aug 31
    const y2026 = byDate(2026);
    expect(y2026.get("2026-04-02")).toEqual({ date: "2026-04-02", name: "Maundy Thursday", type: "REGULAR" });
    expect(y2026.get("2026-04-03")).toEqual({ date: "2026-04-03", name: "Good Friday", type: "REGULAR" });
    expect(y2026.get("2026-04-04")).toEqual({ date: "2026-04-04", name: "Black Saturday", type: "SPECIAL_NON_WORKING" });
    expect(y2026.get("2026-08-31")).toEqual({ date: "2026-08-31", name: "National Heroes Day", type: "REGULAR" });
    expect(y2026.get("2026-05-01")?.name).toBe("Labor Day");
    expect(y2026.get("2026-06-12")?.name).toBe("Independence Day");
    expect(y2026.get("2026-08-21")?.type).toBe("SPECIAL_NON_WORKING");
    expect(y2026.get("2026-11-01")?.type).toBe("SPECIAL_NON_WORKING");
    expect(y2026.get("2026-11-02")?.type).toBe("SPECIAL_NON_WORKING");
    expect(y2026.get("2026-11-30")?.type).toBe("REGULAR");
    expect(y2026.get("2026-12-08")?.type).toBe("SPECIAL_NON_WORKING");
    expect(y2026.get("2026-12-24")?.type).toBe("SPECIAL_NON_WORKING");
    expect(y2026.get("2026-12-25")?.type).toBe("REGULAR");

    // 2027: Easter Sunday Mar 28 -> Maundy Thu Mar 25, Good Fri Mar 26, Black Sat Mar 27; National Heroes Mon Aug 30
    const y2027 = byDate(2027);
    expect(y2027.get("2027-03-25")).toEqual({ date: "2027-03-25", name: "Maundy Thursday", type: "REGULAR" });
    expect(y2027.get("2027-03-26")).toEqual({ date: "2027-03-26", name: "Good Friday", type: "REGULAR" });
    expect(y2027.get("2027-03-27")).toEqual({ date: "2027-03-27", name: "Black Saturday", type: "SPECIAL_NON_WORKING" });
    expect(y2027.get("2027-08-30")).toEqual({ date: "2027-08-30", name: "National Heroes Day", type: "REGULAR" });
  });

  it("sorts presets chronologically with unique dates and plain labels", () => {
    const presets = getPhHolidayPresets(2026);
    const dates = presets.map((p) => p.date);
    expect(dates).toEqual([...dates].sort());
    expect(new Set(dates).size).toBe(dates.length);
    expect(presets.length).toBe(17);
    expect(HOLIDAY_TYPE_LABELS).toEqual({
      REGULAR: "Regular holiday",
      SPECIAL_NON_WORKING: "Special non-working day",
      OFFICE_CLOSURE: "Office closure",
    });
  });
});

describe("workday math and pace with holidays", () => {
  const monToFri = [1, 2, 3, 4, 5];
  // 2026-04-02 (Thu) & 2026-04-03 (Fri) are Holy Week; 2026-04-04 is Saturday.
  const holidays = new Set(["2026-04-02", "2026-04-03", "2026-04-04"]);

  it("excludes holidays from isWorkday and workdaysBetween", () => {
    expect(isWorkday("2026-04-01", monToFri, holidays)).toBe(true);
    expect(isWorkday("2026-04-02", monToFri, holidays)).toBe(false);
    expect(isWorkday("2026-04-04", monToFri, holidays)).toBe(false);

    // Mon Mar 30 – Fri Apr 3: 5 weekdays normally, 3 with Thu & Fri holidays
    expect(workdaysBetween("2026-03-30", "2026-04-03", monToFri)).toBe(5);
    expect(workdaysBetween("2026-03-30", "2026-04-03", monToFri, holidays)).toBe(3);
  });

  it("excludes holidays from workdaysSoFar while still clamping to internship dates", () => {
    expect(
      workdaysSoFar(
        "2026-03-30",
        "2026-04-10",
        "2026-04-03",
        monToFri,
        { startIso: "2026-03-31", endIso: null },
        holidays,
      ),
    ).toBe(2); // Tue Mar 31, Wed Apr 1 (Thu & Fri are holidays)
  });

  it("adjusts expected pace in paceDeltaMinutes when holidays are present", () => {
    // Mon Mar 30 – Fri Apr 10: 10 weekdays normally, 8 with 2 weekday holidays.
    // By Fri Apr 3: 3 elapsed workdays of 8 total (instead of 5 of 10).
    const delta = paceDeltaMinutes({
      creditedMinutes: 1200,
      requiredMinutes: 4800,
      startIso: "2026-03-30",
      endIso: "2026-04-10",
      todayIso: "2026-04-03",
      workdays: monToFri,
      holidayDates: holidays,
    });
    expect(delta).toBe(1200 - Math.round((4800 * 3) / 8));
  });
});

describe("holiday cache resilience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fails open to an empty array when the holiday table does not exist yet", async () => {
    prismaMock.holiday.findMany.mockRejectedValueOnce(knownPrismaError("P2021"));
    await expect(getCachedOfficeHolidays(OFFICE.id)).resolves.toEqual([]);
  });

  it("rethrows non-schema errors from the holiday cache", async () => {
    prismaMock.holiday.findMany.mockRejectedValueOnce(new Error("connection lost"));
    await expect(getCachedOfficeHolidays(OFFICE.id)).rejects.toThrow("connection lost");
  });
});

describe("holidays module", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.office.findFirst.mockResolvedValue(OFFICE);
    prismaMock.office.findUnique.mockResolvedValue(OFFICE);
    prismaMock.auditEvent.create.mockResolvedValue({ id: "audit-1" });
  });

  it("lists holidays with available years and optional year filter, without swallowing schema-behind errors", async () => {
    prismaMock.holiday.findMany.mockResolvedValueOnce([
      { id: "h1", officeId: OFFICE.id, date: new Date("2025-12-25T00:00:00Z"), name: "Christmas Day", type: "REGULAR" },
      { id: "h2", officeId: OFFICE.id, date: new Date("2026-01-01T00:00:00Z"), name: "New Year's Day", type: "REGULAR" },
    ]);

    const result = await listHolidays({ year: 2026 });
    expect(result.officeId).toBe(OFFICE.id);
    expect(result.officeName).toBe(OFFICE.name);
    expect(result.availableYears).toEqual([2025, 2026]);
    expect(result.holidays).toEqual([
      { id: "h2", officeId: OFFICE.id, date: "2026-01-01", name: "New Year's Day", type: "REGULAR" },
    ]);

    prismaMock.holiday.findMany.mockRejectedValueOnce(knownPrismaError("P2021"));
    await expect(listHolidays()).rejects.toThrow("Prisma P2021");
  });

  it("validates input and creates a holiday with an audit entry", async () => {
    await expect(
      createHoliday({ actorId: ACTOR, date: "2026-02-30", name: "Invalid", type: "REGULAR", correlationId: CORR }),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_DATE" });

    await expect(
      createHoliday({ actorId: ACTOR, date: "2026-06-12", name: "   ", type: "REGULAR", correlationId: CORR }),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_NAME" });

    prismaMock.holiday.create.mockResolvedValueOnce({
      id: "33333333-3333-4333-8333-333333333333",
      officeId: OFFICE.id,
      date: new Date("2026-06-12T00:00:00Z"),
      name: "Independence Day",
      type: "REGULAR",
    });

    const created = await createHoliday({
      actorId: ACTOR,
      date: "2026-06-12",
      name: "  Independence Day  ",
      type: "REGULAR",
      correlationId: CORR,
    });

    expect(created).toEqual({
      id: "33333333-3333-4333-8333-333333333333",
      officeId: OFFICE.id,
      date: "2026-06-12",
      name: "Independence Day",
      type: "REGULAR",
    });
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: ACTOR,
          action: "holiday.created",
          resourceType: "holiday",
          resourceId: "33333333-3333-4333-8333-333333333333",
        }),
      }),
    );
  });

  it("maps unique date conflicts to 409 DUPLICATE_HOLIDAY on create and update", async () => {
    prismaMock.holiday.create.mockRejectedValueOnce(knownPrismaError("P2002"));
    await expect(
      createHoliday({ actorId: ACTOR, date: "2026-06-12", name: "Duplicate", type: "REGULAR", correlationId: CORR }),
    ).rejects.toMatchObject({
      status: 409,
      code: "DUPLICATE_HOLIDAY",
      message: "A holiday is already listed on that date.",
    });

    prismaMock.holiday.findUnique.mockResolvedValueOnce({
      id: "33333333-3333-4333-8333-333333333333",
      officeId: OFFICE.id,
      date: new Date("2026-06-11T00:00:00Z"),
      name: "Old Name",
      type: "OFFICE_CLOSURE",
    });
    prismaMock.holiday.update.mockRejectedValueOnce(knownPrismaError("P2002"));
    await expect(
      updateHoliday({
        actorId: ACTOR,
        id: "33333333-3333-4333-8333-333333333333",
        date: "2026-06-12",
        name: "Moved",
        type: "OFFICE_CLOSURE",
        correlationId: CORR,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "DUPLICATE_HOLIDAY",
    });
  });

  it("updates and deletes holidays and returns 404 when not found", async () => {
    prismaMock.holiday.findUnique.mockResolvedValueOnce(null);
    await expect(
      updateHoliday({
        actorId: ACTOR,
        id: "44444444-4444-4444-8444-444444444444",
        date: "2026-07-01",
        name: "Closure",
        type: "OFFICE_CLOSURE",
        correlationId: CORR,
      }),
    ).rejects.toMatchObject({ status: 404, code: "HOLIDAY_NOT_FOUND" });

    prismaMock.holiday.findUnique.mockResolvedValueOnce({
      id: "44444444-4444-4444-8444-444444444444",
      officeId: OFFICE.id,
      date: new Date("2026-07-01T00:00:00Z"),
      name: "Old",
      type: "OFFICE_CLOSURE",
    });
    prismaMock.holiday.update.mockResolvedValueOnce({
      id: "44444444-4444-4444-8444-444444444444",
      officeId: OFFICE.id,
      date: new Date("2026-07-02T00:00:00Z"),
      name: "Typhoon suspension",
      type: "OFFICE_CLOSURE",
    });

    const updated = await updateHoliday({
      actorId: ACTOR,
      id: "44444444-4444-4444-8444-444444444444",
      date: "2026-07-02",
      name: "Typhoon suspension",
      type: "OFFICE_CLOSURE",
      correlationId: CORR,
    });
    expect(updated.name).toBe("Typhoon suspension");
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "holiday.updated" }) }),
    );

    prismaMock.holiday.findUnique.mockResolvedValueOnce(null);
    await expect(
      deleteHoliday({ actorId: ACTOR, id: "44444444-4444-4444-8444-444444444444", correlationId: CORR }),
    ).rejects.toMatchObject({ status: 404, code: "HOLIDAY_NOT_FOUND" });

    prismaMock.holiday.findUnique.mockResolvedValueOnce({
      id: "44444444-4444-4444-8444-444444444444",
      officeId: OFFICE.id,
      date: new Date("2026-07-02T00:00:00Z"),
      name: "Typhoon suspension",
      type: "OFFICE_CLOSURE",
    });
    prismaMock.holiday.delete.mockResolvedValueOnce({ id: "44444444-4444-4444-8444-444444444444" });

    await expect(
      deleteHoliday({ actorId: ACTOR, id: "44444444-4444-4444-8444-444444444444", correlationId: CORR }),
    ).resolves.toEqual({ id: "44444444-4444-4444-8444-444444444444" });
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "holiday.deleted" }) }),
    );
  });

  it("loads PH holiday presets idempotently, skipping dates already configured", async () => {
    await expect(
      loadPhHolidaysForYear({ actorId: ACTOR, year: 2019, correlationId: CORR }),
    ).rejects.toMatchObject({ status: 400, code: "INVALID_YEAR" });

    // Simulate 2 dates already present for 2026
    prismaMock.holiday.findMany
      .mockResolvedValueOnce([
        { date: new Date("2026-01-01T00:00:00Z") },
        { date: new Date("2026-12-25T00:00:00Z") },
      ])
      .mockResolvedValueOnce(
        getPhHolidayPresets(2026).map((p, idx) => ({
          id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
          officeId: OFFICE.id,
          date: new Date(`${p.date}T00:00:00Z`),
          name: p.name,
          type: p.type,
        })),
      );
    prismaMock.holiday.createMany.mockResolvedValueOnce({ count: 15 });

    const res = await loadPhHolidaysForYear({ actorId: ACTOR, year: 2026, correlationId: CORR });
    expect(res.year).toBe(2026);
    expect(res.added).toBe(15);
    expect(res.skipped).toBe(2);
    expect(res.holidays).toHaveLength(17);

    expect(prismaMock.holiday.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: expect.arrayContaining([
          expect.objectContaining({ officeId: OFFICE.id, name: "Good Friday", type: "REGULAR", createdById: ACTOR }),
        ]),
      }),
    );
    const insertedArg = prismaMock.holiday.createMany.mock.calls[0]![0] as { data: { date: Date }[] };
    expect(insertedArg.data).toHaveLength(15);
    expect(insertedArg.data.some((d) => d.date.toISOString().slice(0, 10) === "2026-01-01")).toBe(false);

    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "holiday.presets_loaded",
          resourceType: "holiday",
          afterValues: expect.objectContaining({ year: 2026, added: 15, skipped: 2 }),
        }),
      }),
    );
  });
});

describe("holiday audit formatting", () => {
  it("formats holiday actions, resource noun, and types in plain English", () => {
    expect(formatAuditAction("holiday.created")).toBe("Added holiday");
    expect(formatAuditAction("holiday.updated")).toBe("Updated holiday");
    expect(formatAuditAction("holiday.deleted")).toBe("Deleted holiday");
    expect(formatAuditAction("holiday.presets_loaded")).toBe("Loaded PH holidays");
    expect(formatAuditResourceType("holiday")).toBe("Holiday");
    expect(formatAuditFieldValue("type", "REGULAR")).toBe("Regular holiday");
    expect(formatAuditFieldValue("type", "SPECIAL_NON_WORKING")).toBe("Special non-working day");
    expect(formatAuditFieldValue("type", "OFFICE_CLOSURE")).toBe("Office closure");
  });
});

describe("holiday API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.requireApiCan.mockResolvedValue({ userId: ACTOR, role: "HR", status: "ACTIVE" });
    prismaMock.office.findFirst.mockResolvedValue(OFFICE);
    prismaMock.auditEvent.create.mockResolvedValue({ id: "audit-1" });
  });

  it("handles GET /api/v1/hr/holidays with optional year and returns 503 when schema is behind", async () => {
    prismaMock.holiday.findMany.mockResolvedValueOnce([
      { id: "h1", officeId: OFFICE.id, date: new Date("2026-06-12T00:00:00Z"), name: "Independence Day", type: "REGULAR" },
    ]);
    const okRes = await listHolidaysRoute(new Request("http://localhost/api/v1/hr/holidays?year=2026"));
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toMatchObject({
      officeId: OFFICE.id,
      availableYears: [2026],
      holidays: [{ date: "2026-06-12", name: "Independence Day" }],
    });

    const badYearRes = await listHolidaysRoute(new Request("http://localhost/api/v1/hr/holidays?year=abc"));
    expect(badYearRes.status).toBe(400);
    expect(await badYearRes.json()).toMatchObject({ error: { code: "INVALID_YEAR" } });

    prismaMock.holiday.findMany.mockRejectedValueOnce(knownPrismaError("P2021"));
    const behindRes = await listHolidaysRoute(new Request("http://localhost/api/v1/hr/holidays"));
    expect(behindRes.status).toBe(503);
    expect(await behindRes.json()).toMatchObject({ error: { code: "SCHEMA_BEHIND" } });
  });

  it("handles POST create, PATCH/DELETE [id] validation, and POST presets", async () => {
    prismaMock.holiday.create.mockResolvedValueOnce({
      id: "55555555-5555-4555-8555-555555555555",
      officeId: OFFICE.id,
      date: new Date("2026-08-21T00:00:00Z"),
      name: "Ninoy Aquino Day",
      type: "SPECIAL_NON_WORKING",
    });

    const createRes = await createHolidayRoute(
      new Request("http://localhost/api/v1/hr/holidays", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: JSON.stringify({ date: "2026-08-21", name: "Ninoy Aquino Day", type: "SPECIAL_NON_WORKING" }),
      }),
    );
    expect(createRes.status).toBe(201);
    expect(await createRes.json()).toMatchObject({ date: "2026-08-21", type: "SPECIAL_NON_WORKING" });

    // Malformed UUID -> 404 NOT_FOUND without hitting Prisma
    const badPatch = await patchHolidayRoute(
      new Request("http://localhost/api/v1/hr/holidays/not-a-uuid", {
        method: "PATCH",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: JSON.stringify({ date: "2026-08-21", name: "X", type: "REGULAR" }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(badPatch.status).toBe(404);
    expect(prismaMock.holiday.findUnique).not.toHaveBeenCalled();

    const badDelete = await deleteHolidayRoute(
      new Request("http://localhost/api/v1/hr/holidays/not-a-uuid", {
        method: "DELETE",
        headers: { origin: "http://localhost" },
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(badDelete.status).toBe(404);

    // Presets route
    prismaMock.holiday.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    prismaMock.holiday.createMany.mockResolvedValueOnce({ count: 17 });
    const presetsRes = await loadPresetsRoute(
      new Request("http://localhost/api/v1/hr/holidays/presets", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: JSON.stringify({ year: 2026 }),
      }),
    );
    expect(presetsRes.status).toBe(200);
    expect(await presetsRes.json()).toMatchObject({ year: 2026, added: 17, skipped: 0 });
  });
});
