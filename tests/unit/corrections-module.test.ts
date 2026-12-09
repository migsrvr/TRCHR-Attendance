import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tx = {
  $queryRaw: vi.fn(),
  internship: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
  attendanceSession: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
  correctionRequest: { findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), create: vi.fn() },
  reviewJob: { upsert: vi.fn() },
  hrReview: { create: vi.fn() },
};
const prisma = {
  $transaction: vi.fn(async (work: (client: typeof tx) => unknown) => work(tx)),
  correctionRequest: { findUnique: vi.fn(), findMany: vi.fn() },
  hrReview: { findUnique: vi.fn() },
  attendanceSession: { findMany: vi.fn() },
  attendancePolicyVersion: { findFirst: vi.fn() },
  // No office set up: workdays fall back to Monday to Friday.
  office: { findFirst: vi.fn().mockResolvedValue(null) },
};

vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/modules/audit", () => ({ recordAuditEvent: vi.fn() }));

const { createCorrection, decideCorrection } = await import("@/modules/corrections");
const { getInternHistoryData } = await import("@/modules/attendance");
const { processReviewJobSoon } = await import("@/lib/http/background");

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const internship = {
  id: "n",
  internUserId: "u",
  status: "ACTIVE",
  startDate: day("2026-10-05"),
  endDate: null,
  attendanceVersion: 1,
  office: { timezone: "Asia/Manila" },
  intern: { name: "Rina Cruz" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-09T02:00:00Z")); // 10:00 on Oct 9 in Manila
  tx.internship.findUnique.mockResolvedValue(internship);
  tx.internship.findUniqueOrThrow.mockResolvedValue(internship);
});

afterEach(() => vi.useRealTimers());

describe("filing a correction", () => {
  const file = (changes: Record<string, string>) =>
    createCorrection({
      actorId: "u",
      internshipId: "n",
      attendanceDate: "2026-10-08",
      reason: "missed_clock_out",
      explanation: "I forgot to scan out when leaving.",
      clientRequestId: "k",
      correlationId: "c",
      ...changes,
    });

  it.each([
    ["voided", { status: "VOID", attendanceDate: day("2026-10-08") }],
    ["for another day", { status: "COMPLETE", attendanceDate: day("2026-10-07") }],
  ])("refuses a session that is %s", async (_name, session) => {
    tx.attendanceSession.findFirst.mockResolvedValue({ id: "s", version: 1, ...session });
    await expect(file({ sessionId: "s", proposedTimeOut: "17:00" })).rejects.toMatchObject({ code: "SESSION_MISMATCH" });
    expect(tx.correctionRequest.create).not.toHaveBeenCalled();
  });

  it("refuses times that have not happened yet", async () => {
    tx.attendanceSession.findFirst.mockResolvedValue(null);
    await expect(
      file({ attendanceDate: "2026-10-09", proposedTimeIn: "08:00", proposedTimeOut: "17:00" }),
    ).rejects.toMatchObject({ status: 422, code: "TIME_IN_FUTURE" });
  });
});

describe("approving a correction", () => {
  const request = {
    id: "r",
    internshipId: "n",
    sessionId: null as string | null,
    status: "PENDING",
    requestVersion: 1,
    baseSessionVersion: null,
    attendanceDate: day("2026-10-08"),
    proposedTimeInUtc: new Date("2026-10-08T00:00:00Z"),
    proposedTimeOutUtc: new Date("2026-10-08T09:00:00Z"),
  };
  const approve = () =>
    decideCorrection({
      correctionRequestId: "r",
      reviewerUserId: "hr",
      operationKey: "op",
      decision: "APPROVE",
      note: "Looks right",
      expectedRequestVersion: 1,
      correlationId: "c",
    });

  const arrange = (changes: Partial<typeof request>) => {
    const row = { ...request, ...changes };
    tx.correctionRequest.findUnique.mockResolvedValue({ ...row, internship });
    tx.correctionRequest.findUniqueOrThrow.mockResolvedValue(row);
    tx.hrReview.create.mockResolvedValue({ id: "review" });
  };

  it("re-checks that the linked session still matches", async () => {
    arrange({ sessionId: "s" });
    tx.attendanceSession.findUnique.mockResolvedValue({
      id: "s",
      version: 1,
      status: "VOID",
      attendanceDate: day("2026-10-08"),
    });
    await expect(approve()).rejects.toMatchObject({ code: "SESSION_MISMATCH" });
  });

  it("counts a still-open session on that day as an overlap", async () => {
    arrange({});
    tx.attendanceSession.findFirst.mockImplementation(async ({ where }) => {
      const open = where.OR?.some((clause: Record<string, unknown>) => clause.effectiveTimeOutUtc === null);
      return open ? { id: "open" } : null;
    });
    await expect(approve()).rejects.toMatchObject({ code: "INTERVAL_OVERLAP" });
  });
});

describe("history", () => {
  const actor = {
    userId: "u",
    name: "Rina Cruz",
    internship: {
      id: "n",
      timeZone: "Asia/Manila",
      startDate: day("2026-10-05"),
      endDate: null,
      requiredMinutes: 1000,
      departmentName: "Sales",
    },
  } as unknown as Parameters<typeof getInternHistoryData>[0];

  it("lists past workdays with no scans so a correction can be filed for them", async () => {
    prisma.attendanceSession.findMany.mockResolvedValue([]);
    prisma.correctionRequest.findMany.mockResolvedValue([]);
    const history = await getInternHistoryData(actor, "2026-10");
    expect(history.days.map((d) => [d.dateIso, d.kind])).toEqual([
      ["2026-10-08", "none"],
      ["2026-10-07", "none"],
      ["2026-10-06", "none"],
      ["2026-10-05", "none"],
    ]);
    expect(history.daysWithHours).toBe(0);
  });
});

describe("advisory reading", () => {
  it("is skipped quietly outside a request", () => {
    expect(() => processReviewJobSoon()).not.toThrow();
  });
});
