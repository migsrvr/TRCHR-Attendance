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
  correctionRequest: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
  hrReview: { findUnique: vi.fn() },
  attendanceSession: { findMany: vi.fn() },
  attendanceScan: { findMany: vi.fn() },
  attendancePolicyVersion: { findFirst: vi.fn(), findMany: vi.fn() },
  // No office set up: workdays fall back to Monday to Friday.
  office: { findFirst: vi.fn().mockResolvedValue(null) },
};

vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/modules/audit", () => ({ recordAuditEvent: vi.fn() }));

const { createCorrection, decideCorrection, getCorrectionDetailForIntern, getCorrectionForReview } = await import(
  "@/modules/corrections"
);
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

describe("correction previews policy lookup", () => {
  const policyV1 = {
    id: "pol-v1",
    officeId: "off-1",
    version: 1,
    status: "PUBLISHED",
    effectiveFromUtc: new Date("2026-10-01T16:00:00Z"), // 2026-10-02 00:00 Manila
    scheduleRules: {
      workdays: [1, 2, 3, 4, 5],
      windows: [{ startMinutes: 8 * 60, endMinutes: 18 * 60 }],
    },
    breakRules: [
      {
        requiredBreakMinutes: 60,
        windowStartMinutes: 12 * 60,
        windowEndMinutes: 13 * 60,
        gapCountsTowardBreak: true,
      },
    ],
    creditRules: { roundingMode: "NONE", roundingUnitMinutes: 1, dailyCapMinutes: 480 },
  };

  const makePolicyV2 = (effectiveFromUtc: Date) => ({
    id: "pol-v2",
    officeId: "off-1",
    version: 2,
    status: "PUBLISHED",
    effectiveFromUtc,
    scheduleRules: {
      workdays: [1, 2, 3, 4, 5],
      windows: [{ startMinutes: 9 * 60, endMinutes: 19 * 60 }],
    },
    breakRules: [],
    creditRules: { roundingMode: "NONE", roundingUnitMinutes: 1, dailyCapMinutes: 600 },
  });

  const internActor = {
    userId: "u",
    name: "Rina Cruz",
    internship: {
      id: "n",
      officeId: "off-1",
      timeZone: "Asia/Manila",
      startDate: day("2026-10-01"),
      endDate: null,
      requiredMinutes: 1000,
      departmentName: "Sales",
    },
  } as unknown as Parameters<typeof getCorrectionDetailForIntern>[0];

  function setupPreviewMocks(options: {
    policiesDesc: Array<typeof policyV1>;
    attendanceDate: string;
    proposedTimeInUtc: Date | null;
    proposedTimeOutUtc: Date | null;
    session?: Record<string, unknown> | null;
    completedSessions?: Array<Record<string, unknown>>;
  }) {
    const baseReq = {
      id: "req-1",
      internshipId: "n",
      sessionId: options.session ? "sess-1" : null,
      attendanceDate: day(options.attendanceDate),
      reasonCategory: "MISSED_CLOCK_IN",
      reason: "Forgot to scan in.",
      status: "PENDING",
      requestVersion: 1,
      submittedAtUtc: new Date("2026-10-09T01:00:00Z"),
      proposedTimeInUtc: options.proposedTimeInUtc,
      proposedTimeOutUtc: options.proposedTimeOutUtc,
      session: options.session ?? null,
      comments: [],
      reviews: [],
    };

    prisma.correctionRequest.findFirst.mockResolvedValue(baseReq);
    prisma.attendancePolicyVersion.findFirst.mockResolvedValue(options.policiesDesc[0] ?? null);
    prisma.attendancePolicyVersion.findMany.mockResolvedValue(options.policiesDesc);

    prisma.correctionRequest.findUnique.mockImplementation(async (args?: Record<string, unknown>) => {
      const include = args?.include as
        | { internship?: { include?: { office?: { include?: { policyVersions?: { take?: number } } } } } }
        | undefined;
      const take = include?.internship?.include?.office?.include?.policyVersions?.take;
      const policyVersions = typeof take === "number" ? options.policiesDesc.slice(0, take) : options.policiesDesc;
      return {
        ...baseReq,
        assessments: [],
        reviewJobs: [],
        internship: {
          id: "n",
          attendanceVersion: 1,
          requiredMinutes: 1000,
          intern: { id: "u", name: "Rina Cruz" },
          department: { name: "Sales" },
          office: {
            timezone: "Asia/Manila",
            geofenceRadiusMeters: 60,
            policyVersions,
          },
          sessions: options.completedSessions ?? [],
        },
      };
    });
    prisma.attendanceScan.findMany.mockResolvedValue([]);
  }

  it("uses the active v1 policy when a newer v2 policy is scheduled for tomorrow", async () => {
    const futureV2 = makePolicyV2(new Date("2026-10-09T16:00:00Z")); // 2026-10-10 00:00 Manila
    setupPreviewMocks({
      policiesDesc: [futureV2, policyV1],
      attendanceDate: "2026-10-08",
      proposedTimeInUtc: new Date("2026-10-08T01:00:00Z"), // 09:00 Manila
      proposedTimeOutUtc: new Date("2026-10-08T10:00:00Z"), // 18:00 Manila
    });

    const internDetail = await getCorrectionDetailForIntern(internActor, "req-1");
    const reviewDetail = await getCorrectionForReview("req-1");

    expect(internDetail?.estimatedCreditMinutes).toBe(480);
    expect(reviewDetail?.proposed.creditedMinutes).toBe(480);
    expect(reviewDetail?.policyNote).toBe("Policy v1");
    expect(reviewDetail?.schedule).toEqual({ start: "08:00", end: "18:00" });
  });

  it("uses v1 for a past missing-day correction whose proposed time in predates an already-active v2", async () => {
    const activeV2 = makePolicyV2(new Date("2026-10-08T16:00:00Z")); // 2026-10-09 00:00 Manila (active now)
    setupPreviewMocks({
      policiesDesc: [activeV2, policyV1],
      attendanceDate: "2026-10-08",
      proposedTimeInUtc: new Date("2026-10-08T01:00:00Z"), // 09:00 Manila on Oct 8 (before v2)
      proposedTimeOutUtc: new Date("2026-10-08T10:00:00Z"), // 18:00 Manila on Oct 8
    });

    const internDetail = await getCorrectionDetailForIntern(internActor, "req-1");
    const reviewDetail = await getCorrectionForReview("req-1");

    expect(internDetail?.estimatedCreditMinutes).toBe(480);
    expect(reviewDetail?.proposed.creditedMinutes).toBe(480);
    expect(reviewDetail?.policyNote).toBe("Policy v1");
    expect(reviewDetail?.schedule).toEqual({ start: "08:00", end: "18:00" });
  });

  it("falls back to the lowest published policy when a missing-day correction predates all published policies", async () => {
    const activeV2 = makePolicyV2(new Date("2026-10-08T16:00:00Z"));
    setupPreviewMocks({
      policiesDesc: [activeV2, policyV1],
      attendanceDate: "2026-10-01",
      proposedTimeInUtc: new Date("2026-10-01T01:00:00Z"), // 09:00 Manila on Oct 1 (predates v1 & v2)
      proposedTimeOutUtc: new Date("2026-10-01T10:00:00Z"),
    });

    const internDetail = await getCorrectionDetailForIntern(internActor, "req-1");
    const reviewDetail = await getCorrectionForReview("req-1");

    expect(internDetail?.estimatedCreditMinutes).toBe(480);
    expect(reviewDetail?.proposed.creditedMinutes).toBe(480);
    expect(reviewDetail?.policyNote).toBe("Policy v1");
    expect(reviewDetail?.schedule).toEqual({ start: "08:00", end: "18:00" });
  });

  it("keeps the linked session policy version regardless of newer active office policies", async () => {
    const activeV2 = makePolicyV2(new Date("2026-10-07T16:00:00Z")); // effective Oct 8 00:00 Manila
    setupPreviewMocks({
      policiesDesc: [activeV2, policyV1],
      attendanceDate: "2026-10-08",
      proposedTimeInUtc: null,
      proposedTimeOutUtc: new Date("2026-10-08T10:00:00Z"), // 18:00 Manila
      session: {
        id: "sess-1",
        version: 1,
        status: "OPEN",
        attendanceDate: day("2026-10-08"),
        effectiveTimeInUtc: new Date("2026-10-08T01:00:00Z"), // 09:00 Manila
        effectiveTimeOutUtc: null,
        timezoneSnapshot: "Asia/Manila",
        policyVersion: policyV1,
      },
    });

    const internDetail = await getCorrectionDetailForIntern(internActor, "req-1");
    const reviewDetail = await getCorrectionForReview("req-1");

    expect(internDetail?.estimatedCreditMinutes).toBe(480);
    expect(prisma.attendancePolicyVersion.findMany).not.toHaveBeenCalled();
    expect(reviewDetail?.proposed.creditedMinutes).toBe(480);
    expect(reviewDetail?.policyNote).toBe("Policy v1");
    expect(reviewDetail?.schedule).toEqual({ start: "08:00", end: "18:00" });
  });

  it("uses an existing same-day session policy on review when no session is directly linked", async () => {
    const activeV2 = makePolicyV2(new Date("2026-10-07T16:00:00Z")); // effective Oct 8 00:00 Manila
    setupPreviewMocks({
      policiesDesc: [activeV2, policyV1],
      attendanceDate: "2026-10-08",
      proposedTimeInUtc: new Date("2026-10-08T01:00:00Z"),
      proposedTimeOutUtc: new Date("2026-10-08T10:00:00Z"),
      completedSessions: [
        {
          id: "same-day-sess",
          status: "COMPLETE",
          attendanceDate: day("2026-10-08"),
          effectiveTimeInUtc: new Date("2026-10-08T00:00:00Z"),
          effectiveTimeOutUtc: new Date("2026-10-08T02:00:00Z"),
          timezoneSnapshot: "Asia/Manila",
          policyVersion: policyV1,
        },
      ],
    });

    const reviewDetail = await getCorrectionForReview("req-1");

    expect(reviewDetail?.proposed.creditedMinutes).toBe(480);
    expect(reviewDetail?.policyNote).toBe("Policy v1");
    expect(reviewDetail?.schedule).toEqual({ start: "08:00", end: "18:00" });
  });

  it("falls back to office-local midnight of attendanceDate when proposedTimeInUtc is missing", async () => {
    const activeV2 = makePolicyV2(new Date("2026-10-08T16:00:00Z")); // effective Oct 9 00:00 Manila
    setupPreviewMocks({
      policiesDesc: [activeV2, policyV1],
      attendanceDate: "2026-10-08",
      proposedTimeInUtc: null,
      proposedTimeOutUtc: new Date("2026-10-08T10:00:00Z"),
    });

    const internDetail = await getCorrectionDetailForIntern(internActor, "req-1");
    const reviewDetail = await getCorrectionForReview("req-1");

    expect(internDetail?.estimatedCreditMinutes).toBeNull();
    expect(prisma.attendancePolicyVersion.findMany).not.toHaveBeenCalled();
    expect(reviewDetail?.proposed.creditedMinutes).toBe(0);
    expect(reviewDetail?.policyNote).toBe("Policy v1");
    expect(reviewDetail?.schedule).toEqual({ start: "08:00", end: "18:00" });
  });
});
