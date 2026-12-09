import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = {
  office: { findFirst: vi.fn() },
  department: { findMany: vi.fn() },
  attendancePolicyVersion: { findFirst: vi.fn() },
};

vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

const { getCachedOfficeMetadata } = await import("@/lib/db/cache");
const { getOfficeWorkdays } = await import("@/lib/db/workdays");

const office = {
  id: "o1",
  name: "Main Office",
  timezone: "Asia/Manila",
  geofenceRadiusMeters: 75,
  maxAccuracyMeters: 35,
};

/** A published policy as the policy editor stores it. */
const policy = (startMinutes: number, endMinutes: number) => ({
  version: 3,
  scheduleRules: { workdays: [1, 2, 3, 4, 5], windows: [{ startMinutes, endMinutes }] },
  breakRules: [],
  creditRules: { roundingMode: "NONE", roundingUnitMinutes: 1, dailyCapMinutes: 480 },
});

describe("office metadata for timelines", () => {
  beforeEach(() => vi.clearAllMocks());

  it("takes the timeline hours from the published policy's work window", async () => {
    prisma.office.findFirst.mockResolvedValue({ ...office, policyVersions: [policy(9 * 60, 17 * 60 + 30)] });
    await expect(getCachedOfficeMetadata()).resolves.toMatchObject({
      latestPolicyVersion: 3,
      latestPolicySchedule: { start: "09:00", end: "17:30" },
    });
  });

  it("falls back to 08:00–19:00 when no policy is published", async () => {
    prisma.office.findFirst.mockResolvedValue({ ...office, policyVersions: [] });
    await expect(getCachedOfficeMetadata()).resolves.toMatchObject({
      latestPolicyVersion: null,
      latestPolicySchedule: { start: "08:00", end: "19:00" },
    });
  });

  it("falls back to 08:00–19:00 when a stored policy cannot be read", async () => {
    prisma.office.findFirst.mockResolvedValue({
      ...office,
      policyVersions: [{ version: 2, scheduleRules: "broken", breakRules: null, creditRules: null }],
    });
    await expect(getCachedOfficeMetadata()).resolves.toMatchObject({
      latestPolicySchedule: { start: "08:00", end: "19:00" },
    });
  });
});

describe("policy in effect", () => {
  beforeEach(() => vi.clearAllMocks());

  it("ignores a published policy whose start date has not come yet", async () => {
    prisma.office.findFirst.mockResolvedValue({ ...office, policyVersions: [] });
    await getCachedOfficeMetadata();
    const where = prisma.office.findFirst.mock.calls[0]?.[0]?.select?.policyVersions?.where;
    expect(where).toMatchObject({ status: "PUBLISHED", effectiveFromUtc: { lte: expect.any(Date) } });
    expect(where.effectiveFromUtc.lte.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("uses the same rule for the workdays of another office", async () => {
    prisma.office.findFirst.mockResolvedValue({ ...office, policyVersions: [] });
    prisma.attendancePolicyVersion.findFirst.mockResolvedValue(null);
    await getOfficeWorkdays("o2");
    expect(prisma.attendancePolicyVersion.findFirst.mock.calls[0]?.[0]?.where).toMatchObject({
      officeId: "o2",
      status: "PUBLISHED",
      effectiveFromUtc: { lte: expect.any(Date) },
    });
  });
});

describe("office workdays", () => {
  beforeEach(() => vi.clearAllMocks());

  it("come with the cached office data, with no query of their own", async () => {
    const mondayToSaturday = { ...policy(480, 1020), scheduleRules: { workdays: [1, 2, 3, 4, 5, 6], windows: [] } };
    prisma.office.findFirst.mockResolvedValue({ ...office, policyVersions: [mondayToSaturday] });
    await expect(getCachedOfficeMetadata()).resolves.toMatchObject({ workdays: [1, 2, 3, 4, 5, 6] });
    await expect(getOfficeWorkdays("o1")).resolves.toEqual([1, 2, 3, 4, 5, 6]);
    await expect(getOfficeWorkdays()).resolves.toEqual([1, 2, 3, 4, 5, 6]);
    expect(prisma.attendancePolicyVersion.findFirst).not.toHaveBeenCalled();
  });

  it("are Monday to Friday when no policy is in effect", async () => {
    prisma.office.findFirst.mockResolvedValue({ ...office, policyVersions: [] });
    await expect(getOfficeWorkdays("o1")).resolves.toEqual([1, 2, 3, 4, 5]);
    prisma.office.findFirst.mockResolvedValue(null);
    await expect(getOfficeWorkdays()).resolves.toEqual([1, 2, 3, 4, 5]);
    expect(prisma.attendancePolicyVersion.findFirst).not.toHaveBeenCalled();
  });
});
