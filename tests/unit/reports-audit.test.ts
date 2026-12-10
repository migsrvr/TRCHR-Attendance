import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dtrCsvRows } from "@/lib/ui/dtr-csv";
import { isWeekend, workdaysBetween } from "@/lib/ui/dtr";

const prisma = {
  $transaction: vi.fn(async (work: (client: unknown) => unknown) => work(prisma)),
  office: { findFirst: vi.fn() },
  holiday: { findMany: vi.fn() },
  department: { findMany: vi.fn() },
  internship: { findMany: vi.fn() },
  auditEvent: { count: vi.fn(), findMany: vi.fn(), create: vi.fn() },
};

vi.mock("@/lib/db", () => ({ prisma }));

const { buildDtrPage } = await import("@/modules/reports");
const { listAuditEntries } = await import("@/modules/audit");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T02:00:00Z"));
  prisma.office.findFirst.mockResolvedValue({
    id: "o",
    name: "Main",
    timezone: "Asia/Manila",
    geofenceRadiusMeters: 100,
    maxAccuracyMeters: 50,
    // Workdays come with the cached office data: Monday to Saturday here.
    policyVersions: [{ version: 1, scheduleRules: { workdays: [1, 2, 3, 4, 5, 6] }, breakRules: [], creditRules: {} }],
  });
  prisma.department.findMany.mockResolvedValue([{ id: "d", name: "Sales", active: true }]);
  prisma.holiday.findMany.mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

describe("policy workdays", () => {
  it("counts the days the policy names", () => {
    expect(isWeekend("2026-10-10", [1, 2, 3, 4, 5, 6])).toBe(false); // Saturday
    expect(workdaysBetween("2026-10-05", "2026-10-11", [1, 2, 3, 4, 5, 6])).toBe(6);
    expect(workdaysBetween("2026-10-05", "2026-10-11")).toBe(5);
  });
});

describe("DTR day with one session still pending", () => {
  const policyVersion = {
    version: 1,
    scheduleRules: { workdays: [1, 2, 3, 4, 5, 6], windows: [{ startMinutes: 480, endMinutes: 1140 }] },
    breakRules: [],
    creditRules: { roundingMode: "NONE", roundingUnitMinutes: 1, dailyCapMinutes: 480 },
  };
  const session = (status: string, timeIn: string, timeOut: string | null) => ({
    attendanceDate: new Date("2026-10-09T00:00:00Z"),
    status,
    effectiveTimeInUtc: new Date(`2026-10-09T${timeIn}:00Z`),
    effectiveTimeOutUtc: timeOut ? new Date(`2026-10-09T${timeOut}:00Z`) : null,
    timezoneSnapshot: "Asia/Manila",
    policyVersion,
  });

  it("keeps the finished hours and says it is partly pending", async () => {
    const intern = { intern: { id: "u", name: "Rina Cruz" }, department: { name: "Sales" } };
    prisma.internship.findMany.mockResolvedValueOnce([{ id: "n", ...intern }]).mockResolvedValueOnce([
      {
        id: "n",
        ...intern,
        requiredMinutes: 6000,
        startDate: new Date("2026-09-01T00:00:00Z"),
        endDate: null,
        sessions: [session("COMPLETE", "00:00", "04:00"), session("REVIEW", "05:00", null)],
        correctionRequests: [],
      },
    ]);

    const page = await buildDtrPage({ subject: "u", period: "custom", from: "2026-10-09", to: "2026-10-10" });
    if (page.report.kind !== "intern") throw new Error("expected an intern report");

    expect(page.report.days[0]).toMatchObject({ state: "credited", creditedMinutes: 240, partlyPending: true });
    expect(page.report.days.map((d) => d.dateIso)).toEqual(["2026-10-09", "2026-10-10"]); // Saturday is a workday
    expect(page.report.workdays).toBe(2);
    expect(page.report.creditedMinutes).toBe(240);
    expect(page.report.pending.map((p) => p.dateIso)).toEqual(["2026-10-09"]);
    expect(dtrCsvRows(page)[1]).toContain("Partly pending");
  });
});

describe("audit log filtering", () => {
  const event = (id: number, action: string) => ({
    id: `e${id}`,
    action,
    resourceType: action.startsWith("office.") ? "office" : "user",
    resourceId: null,
    occurredAtUtc: new Date("2026-10-09T02:00:00Z"),
    beforeValues: null,
    afterValues: null,
    correlationId: "c",
    actor: null,
  });

  it("filters by office days", async () => {
    prisma.auditEvent.count.mockResolvedValue(0);
    prisma.auditEvent.findMany.mockResolvedValue([]);
    await listAuditEntries({ from: "2026-10-09", to: "2026-10-09" });
    expect(prisma.auditEvent.findMany.mock.calls[0]?.[0].where.occurredAtUtc).toEqual({
      gte: new Date("2026-10-08T16:00:00.000Z"),
      lt: new Date("2026-10-09T16:00:00.000Z"),
    });
  });

  it("filters before it pages, so matches beyond the first page are found", async () => {
    const rows = [event(1, "account.disabled"), event(2, "account.enabled"), event(3, "office.updated")];
    prisma.auditEvent.count.mockResolvedValue(rows.length);
    prisma.auditEvent.findMany.mockImplementation(async ({ take }) => rows.slice(0, take));
    const log = await listAuditEntries({ category: "office", limit: 1 });
    expect(log.entries.map((entry) => entry.id)).toEqual(["e3"]);
    expect(log.total).toBe(1);
  });

  it("refuses an export that would leave rows out", async () => {
    prisma.auditEvent.count.mockResolvedValue(10_001);
    prisma.auditEvent.findMany.mockResolvedValue([]);
    await expect(listAuditEntries({ exportAll: true })).rejects.toMatchObject({ code: "EXPORT_TOO_LARGE" });
  });
});
