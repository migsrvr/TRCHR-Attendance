/**
 * PostgreSQL checks for the pilot fixes: transaction rollback, expired logins,
 * open-session overlaps, DTR reads during a decision, and the photo purge.
 *
 * Runs only when TEST_DATABASE_URL points to a throwaway, migrated database.
 */

import { randomUUID } from "node:crypto";

import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim();

const failAudit = vi.hoisted(() => ({ action: "" }));

vi.mock("@/modules/audit", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/modules/audit")>();
  return {
    ...real,
    recordAuditEvent: async (...args: Parameters<typeof real.recordAuditEvent>) => {
      if (args[1].action === failAudit.action) throw new Error("injected failure before commit");
      return real.recordAuditEvent(...args);
    },
  };
});

describe.skipIf(!TEST_DB_URL)("PostgreSQL pilot checks", () => {
  const tag = randomUUID().slice(0, 8);
  const secret = "test-integration-qr-signing-secret-32chars!!";
  const password = "integration-pass-123";
  const office = { latitude: 14.5547, longitude: 121.0244 };

  let prisma: (typeof import("@/lib/db"))["prisma"];
  let attendance: typeof import("@/modules/attendance");
  let corrections: typeof import("@/modules/corrections");
  let reports: typeof import("@/modules/reports");
  let retention: typeof import("@/worker/retention");
  let session: typeof import("@/lib/auth/session");
  let authModule: typeof import("@/lib/auth");

  const ids = { office: "", department: "", policy: "", hr: "", intern: "", internship: "", out: "" };
  let outToken = "";
  const email = `pilot-${tag}@example.test`;

  const utc = (value: string) => new Date(value);
  const day = (iso: string) => utc(`${iso}T00:00:00Z`);

  async function addSession(date: string, timeIn: string, timeOut: string | null) {
    return prisma.attendanceSession.create({
      data: {
        internshipId: ids.internship,
        policyVersionId: ids.policy,
        attendanceDate: day(date),
        effectiveTimeInUtc: utc(`${date}T${timeIn}:00Z`),
        effectiveTimeOutUtc: timeOut ? utc(`${date}T${timeOut}:00Z`) : null,
        status: timeOut ? "COMPLETE" : "OPEN",
        version: 1,
        timezoneSnapshot: "Asia/Manila",
        departmentIdSnapshot: ids.department,
      },
    });
  }

  async function fileCorrection(date: string, timeIn: string, timeOut: string) {
    return corrections.createCorrection({
      actorId: ids.intern,
      internshipId: ids.internship,
      attendanceDate: date,
      reason: "technical_issue",
      explanation: "The scanner would not load at the entrance that day.",
      proposedTimeIn: timeIn,
      proposedTimeOut: timeOut,
      clientRequestId: randomUUID(),
      correlationId: randomUUID(),
    });
  }

  const approve = async (correctionRequestId: string) => {
    const internship = await prisma.internship.findUniqueOrThrow({ where: { id: ids.internship } });
    return corrections.decideCorrection({
      correctionRequestId,
      reviewerUserId: ids.hr,
      operationKey: randomUUID(),
      decision: "APPROVE",
      note: "Checked with the supervisor.",
      expectedRequestVersion: 1,
      expectedAttendanceVersion: internship.attendanceVersion,
      correlationId: randomUUID(),
    });
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.QR_SIGNING_KEY_SECRET = secret;
    process.env.QR_SIGNING_KEYS_JSON = "";
    process.env.QR_ACTIVE_KID = "k1";
    process.env.QR_ISSUER = "trchr:office";
    process.env.QR_AUDIENCE = "trchr:attendance";
    process.env.BETTER_AUTH_SECRET = "integration-auth-secret-at-least-32-chars";
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    process.env.JEV_MODE = "stub";

    ({ prisma } = await import("@/lib/db"));
    attendance = await import("@/modules/attendance");
    corrections = await import("@/modules/corrections");
    reports = await import("@/modules/reports");
    retention = await import("@/worker/retention");
    session = await import("@/lib/auth/session");
    authModule = await import("@/lib/auth");
    const { signQrCredential } = await import("@/lib/qr/signer");

    ids.office = (
      await prisma.office.create({
        data: {
          name: `Pilot Office ${tag}`,
          timezone: "Asia/Manila",
          ...office,
          geofenceRadiusMeters: 75,
          maxAccuracyMeters: 35,
          configVersion: 1,
        },
      })
    ).id;
    ids.department = (await prisma.department.create({ data: { name: `Pilot Dept ${tag}`, active: true } })).id;
    ids.policy = (
      await prisma.attendancePolicyVersion.create({
        data: {
          officeId: ids.office,
          version: 1,
          status: "PUBLISHED",
          effectiveFromUtc: day("2025-01-01"),
          publishedAtUtc: day("2025-01-01"),
          scheduleRules: { workdays: [0, 1, 2, 3, 4, 5, 6], windows: [{ startMinutes: 0, endMinutes: 1440 }] },
          breakRules: [],
          creditRules: { roundingMode: "NONE", roundingUnitMinutes: 1, dailyCapMinutes: 480 },
        },
      })
    ).id;

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    ids.out = (
      await prisma.qrCheckpoint.create({
        data: {
          officeId: ids.office,
          name: "Lobby",
          action: "TIME_OUT",
          credentialVersion: 1,
          credentialExpiresAtUtc: expiresAt,
          active: true,
        },
      })
    ).id;
    outToken = await signQrCredential(
      {
        iss: "trchr:office",
        aud: "trchr:attendance",
        kid: "k1",
        checkpointId: ids.out,
        action: "TIME_OUT",
        credentialVersion: 1,
        expiresAtUtc: expiresAt,
      },
      secret,
    );

    ids.hr = (
      await prisma.user.create({
        data: { email: `hr-${email}`, name: "Pilot HR", role: "HR", status: "ACTIVE", emailVerified: true },
      })
    ).id;
    ids.intern = (
      await prisma.user.create({
        data: { email, name: "Pilot Intern", role: "INTERN", status: "ACTIVE", emailVerified: true },
      })
    ).id;
    await prisma.account.create({
      data: {
        accountId: ids.intern,
        providerId: "credential",
        userId: ids.intern,
        password: await hashPassword(password),
      },
    });
    ids.internship = (
      await prisma.internship.create({
        data: {
          internUserId: ids.intern,
          departmentId: ids.department,
          officeId: ids.office,
          requiredMinutes: 24_000,
          startDate: day("2025-01-01"),
          status: "ACTIVE",
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("stops accepting a login once its session has expired", async () => {
    const response = await authModule.auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
    });
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const headers = new Headers({ cookie });
    await expect(session.getServerActor(headers)).resolves.toMatchObject({ userId: ids.intern });

    await prisma.session.updateMany({ where: { userId: ids.intern }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(session.getServerActor(headers)).resolves.toBeNull();
  });

  it("gives an internship with no end date no end date on the intern's home", async () => {
    const internship = await prisma.internship.findUniqueOrThrow({ where: { id: ids.internship } });
    expect(internship.endDate).toBeNull();
    const home = await attendance.getInternHomeData({
      userId: ids.intern,
      email,
      name: "Pilot Intern",
      role: "INTERN",
      status: "ACTIVE",
      sessionId: "pilot-session",
      internship: {
        id: internship.id,
        departmentId: ids.department,
        departmentName: `Pilot Dept ${tag}`,
        officeId: ids.office,
        officeName: `Pilot Office ${tag}`,
        timeZone: "Asia/Manila",
        requiredMinutes: internship.requiredMinutes,
        startDate: internship.startDate,
        endDate: null,
        status: "ACTIVE",
        attendanceVersion: internship.attendanceVersion,
      },
    });
    // It used to fall back to today, so the home screen said "Ends <today>".
    expect(home.hours.endDateIso).toBeNull();
    expect(home.hours.workdaysLeft).toBe(0);
  });

  it("leaves nothing behind when a decision fails before commit", async () => {
    const request = await fileCorrection("2025-03-03", "09:00", "17:00");
    failAudit.action = "review.approve";
    await expect(approve(request.id)).rejects.toThrow("injected failure");
    failAudit.action = "";

    await expect(prisma.attendanceSession.count({ where: { internshipId: ids.internship, attendanceDate: day("2025-03-03") } })).resolves.toBe(0);
    await expect(prisma.hrReview.count({ where: { correctionRequestId: request.id } })).resolves.toBe(0);
    await expect(prisma.correctionRequest.findUniqueOrThrow({ where: { id: request.id } })).resolves.toMatchObject({
      status: "PENDING",
    });
  });

  it("refuses a correction that overlaps a session still open that day", async () => {
    const request = await fileCorrection("2025-03-04", "09:00", "17:00");
    // 10:00 Manila, opened after the request was filed.
    const open = await addSession("2025-03-04", "02:00", null);
    await prisma.correctionRequest.update({ where: { id: request.id }, data: { sessionId: null } });
    await expect(approve(request.id)).rejects.toMatchObject({ code: "INTERVAL_OVERLAP" });
    await prisma.attendanceSession.delete({ where: { id: open.id } });
  });

  it("answers a Time out that would overlap another record", async () => {
    const now = Date.now();
    const iso = new Date(now).toISOString();
    const base = {
      internshipId: ids.internship,
      policyVersionId: ids.policy,
      attendanceDate: day(iso.slice(0, 10)),
      version: 1,
      timezoneSnapshot: "Asia/Manila",
      departmentIdSnapshot: ids.department,
    };
    const open = await prisma.attendanceSession.create({
      data: { ...base, effectiveTimeInUtc: new Date(now - 3 * 3_600_000), status: "OPEN" },
    });
    const other = await prisma.attendanceSession.create({
      data: {
        ...base,
        effectiveTimeInUtc: new Date(now - 2 * 3_600_000),
        effectiveTimeOutUtc: new Date(now - 3_600_000),
        status: "COMPLETE",
      },
    });

    const intent = await attendance.createScanIntent({ actorId: ids.intern, qrToken: outToken, correlationId: randomUUID() });
    const outcome = await attendance.submitScan({
      actorId: ids.intern,
      intentId: intent.intentId,
      requestKey: randomUUID(),
      location: { ...office, accuracyMeters: 12, capturedAtUtc: new Date() },
      correlationId: randomUUID(),
    });

    expect(outcome.httpStatus).toBe(409);
    expect(JSON.stringify(outcome)).toContain("SESSION_OVERLAP");
    await expect(prisma.attendanceSession.findUniqueOrThrow({ where: { id: open.id } })).resolves.toMatchObject({
      status: "OPEN",
    });
    await prisma.attendanceScan.deleteMany({ where: { internshipId: ids.internship } });
    await prisma.scanIntent.deleteMany({ where: { internshipId: ids.internship } });
    await prisma.attendanceSession.deleteMany({ where: { id: { in: [open.id, other.id] } } });
  });

  it("gives a DTR read during a decision either the old or the new total, never a mix", async () => {
    const request = await fileCorrection("2025-03-05", "09:00", "17:00");
    const read = () =>
      reports.buildDtrPage({ subject: ids.intern, period: "custom", from: "2025-03-05", to: "2025-03-05" });
    const [page] = await Promise.all([read(), approve(request.id)]);
    const after = await read();
    if (page.report.kind !== "intern" || after.report.kind !== "intern") throw new Error("expected intern reports");

    expect(after.report.creditedMinutes).toBe(480);
    expect([0, 480]).toContain(page.report.creditedMinutes);
    expect(page.report.days.reduce((sum, d) => sum + d.creditedMinutes, 0)).toBe(page.report.creditedMinutes);
  });

  it("deletes old scan photos and keeps the rest of the evidence", async () => {
    const attendanceSession = await addSession("2025-03-06", "01:00", "09:00");
    const scan = (receivedAtUtc: Date, action: "TIME_IN" | "TIME_OUT") =>
      prisma.attendanceScan.create({
        data: {
          internshipId: ids.internship,
          sessionId: attendanceSession.id,
          checkpointId: ids.out,
          actionSnapshot: action,
          receivedAtUtc,
          validationStatus: "ACCEPTED",
          validationFlags: [],
          locationEvidence: {
            latitude: office.latitude,
            selfieDataUrl: "data:image/jpeg;base64,AAAA",
            selfieSha256: "a",
            wallPosterDataUrl: "data:image/jpeg;base64,BBBB",
          },
        },
      });
    const old = await scan(new Date(Date.now() - 100 * 86_400_000), "TIME_IN");
    const recent = await scan(new Date(Date.now() - 1 * 86_400_000), "TIME_OUT");

    const result = await retention.runRetentionCleanup({ env: { PHOTO_RETENTION_DAYS: "90" } });
    expect(result.purgedPhotoScans).toBeGreaterThanOrEqual(1);

    const purged = await prisma.attendanceScan.findUniqueOrThrow({ where: { id: old.id } });
    const text = JSON.stringify(purged.locationEvidence);
    expect(text).not.toContain("base64");
    expect(text).toContain("photosPurgedAtUtc");
    expect(purged.locationEvidence).toMatchObject({ latitude: office.latitude });
    const kept = await prisma.attendanceScan.findUniqueOrThrow({ where: { id: recent.id } });
    expect(JSON.stringify(kept.locationEvidence)).toContain("base64");
  });
});
