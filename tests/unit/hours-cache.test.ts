import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = { attendanceSession: { findMany: vi.fn() } };
const cacheOptions: { tags?: string[]; revalidate?: number }[] = [];

vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: unknown, _key: unknown, options: { tags?: string[]; revalidate?: number }) => {
    cacheOptions.push(options);
    return fn;
  },
}));

const { HOURS_CACHE_TAG, getCreditedMinutesByInternship } = await import("@/lib/db/hours-cache");
const { OFFICE_CACHE_TAG } = await import("@/lib/db/cache");

/** 08:00–19:00, a 60 min break between 12:00 and 14:00, 5 min rounding down, 8h cap. */
const policyVersion = {
  version: 1,
  scheduleRules: { workdays: [1, 2, 3, 4, 5], windows: [{ startMinutes: 480, endMinutes: 1140 }] },
  breakRules: [{ requiredBreakMinutes: 60, windowStartMinutes: 720, windowEndMinutes: 840, gapCountsTowardBreak: true }],
  creditRules: { roundingMode: "FLOOR", roundingUnitMinutes: 5, dailyCapMinutes: 480 },
};

const session = (internshipId: string, dateIso: string, timeIn: string, timeOut: string) => ({
  internshipId,
  attendanceDate: new Date(`${dateIso}T00:00:00Z`),
  status: "COMPLETE",
  effectiveTimeInUtc: new Date(`${dateIso}T${timeIn}:00+08:00`),
  effectiveTimeOutUtc: new Date(`${dateIso}T${timeOut}:00+08:00`),
  timezoneSnapshot: "Asia/Manila",
  policyVersion,
});

describe("credited minutes per internship", () => {
  beforeEach(() => vi.clearAllMocks());

  it("adds up each internship's finished days with the credit rules", async () => {
    prisma.attendanceSession.findMany.mockResolvedValue([
      session("a", "2026-03-02", "09:00", "17:00"),
      session("a", "2026-03-03", "09:00", "17:00"),
      session("b", "2026-03-02", "09:00", "17:00"),
    ]);
    await expect(getCreditedMinutesByInternship(["b", "a", "c"])).resolves.toEqual({ a: 840, b: 420, c: 0 });
    expect(prisma.attendanceSession.findMany.mock.calls[0]?.[0]?.where).toEqual({
      internshipId: { in: ["a", "b", "c"] },
      status: "COMPLETE",
    });
  });

  it("asks nothing for no internships", async () => {
    await expect(getCreditedMinutesByInternship([])).resolves.toEqual({});
    expect(prisma.attendanceSession.findMany).not.toHaveBeenCalled();
  });

  it("is cleared by its own tag and by a policy publish (office tag)", () => {
    expect(cacheOptions).toContainEqual({ revalidate: 60, tags: [HOURS_CACHE_TAG, OFFICE_CACHE_TAG] });
  });
});
