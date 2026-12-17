/**
 * PostgreSQL checks for deleting an intern: every row that belongs to them goes
 * (account, internship, scans with selfies, sessions, corrections and their
 * reviews, links), other interns are untouched, and the audit log keeps who
 * deleted whom.
 *
 * Runs only when TEST_DATABASE_URL points to a throwaway, migrated database.
 */

import { randomUUID } from "node:crypto";

import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { formatAuditAction } from "@/lib/ui/audit-format";

const TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim();

vi.mock("@/lib/mail", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/mail")>();
  return { ...real, sendAccountChangedEmail: async () => ({ delivered: true }), sendSetupLinkEmail: async () => ({ delivered: true }) };
});

describe.skipIf(!TEST_DB_URL)("PostgreSQL intern delete", () => {
  const tag = randomUUID().slice(0, 8);
  const secret = "test-integration-qr-signing-secret-32chars!!";
  const office = { latitude: 14.5547, longitude: 121.0244 };

  let prisma: (typeof import("@/lib/db"))["prisma"];
  let accounts: typeof import("@/modules/accounts");
  let attendance: typeof import("@/modules/attendance");
  let corrections: typeof import("@/modules/corrections");
  let audit: typeof import("@/modules/audit");

  const ids = { office: "", department: "", policy: "", hr: "", in: "" };
  let inToken = "";

  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const hrActor = () => ({ userId: ids.hr, email: `hr-del-${tag}@example.test`, name: "Delete HR", role: "HR" as const, status: "ACTIVE" as const, sessionId: "s" });

  /** An intern with a password, a sign-in session, an internship and a setup link. */
  async function makeIntern(name: string) {
    const user = await prisma.user.create({
      data: { email: `${name.toLowerCase().replace(/\s+/g, "-")}-${tag}@example.test`, name, role: "INTERN", status: "ACTIVE", emailVerified: true },
    });
    await prisma.account.create({
      data: { accountId: user.id, providerId: "credential", userId: user.id, password: await hashPassword("delete-pass-123") },
    });
    await prisma.session.create({
      data: { userId: user.id, token: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) },
    });
    await prisma.verification.create({
      data: { identifier: `setup:${user.id}`, value: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const internship = await prisma.internship.create({
      data: {
        internUserId: user.id,
        departmentId: ids.department,
        officeId: ids.office,
        requiredMinutes: 24_000,
        startDate: day("2025-01-01"),
        status: "ACTIVE",
      },
    });
    await prisma.internshipAssignment.create({
      data: { internshipId: internship.id, departmentId: ids.department, officeId: ids.office, effectiveFromDate: day("2025-01-01") },
    });
    return { userId: user.id, internshipId: internship.id, name };
  }

  /** Real scan, real correction with a comment, HR approval and an assessment. */
  async function giveHistory(intern: { userId: string; internshipId: string }) {
    const intent = await attendance.createScanIntent({ actorId: intern.userId, qrToken: inToken, correlationId: randomUUID() });
    const scan = await attendance.submitScan({
      actorId: intern.userId,
      intentId: intent.intentId,
      requestKey: randomUUID(),
      location: { ...office, accuracyMeters: 10, capturedAtUtc: new Date() },
      correlationId: randomUUID(),
    });
    expect(scan.httpStatus, JSON.stringify(scan)).toBeLessThan(300);

    const request = await corrections.createCorrection({
      actorId: intern.userId,
      internshipId: intern.internshipId,
      attendanceDate: "2025-03-05",
      reason: "technical_issue",
      explanation: "The scanner would not load at the entrance that day.",
      proposedTimeIn: "09:00",
      proposedTimeOut: "17:00",
      clientRequestId: randomUUID(),
      correlationId: randomUUID(),
    });
    await corrections.addCorrectionComment({
      actor: hrActor(),
      correctionRequestId: request.id,
      message: "Which entrance was it?",
      correlationId: randomUUID(),
    });
    await prisma.jevAssessment.create({
      data: {
        correctionRequestId: request.id,
        requestVersion: 1,
        modelVersion: "stub",
        criteriaVersion: "1",
        inputFingerprint: randomUUID(),
        inputSnapshot: {},
      },
    });
    const current = await prisma.correctionRequest.findUniqueOrThrow({ where: { id: request.id } });
    const internship = await prisma.internship.findUniqueOrThrow({ where: { id: intern.internshipId } });
    await corrections.decideCorrection({
      correctionRequestId: request.id,
      reviewerUserId: ids.hr,
      operationKey: randomUUID(),
      decision: "APPROVE",
      note: "Checked with the supervisor.",
      expectedRequestVersion: current.requestVersion,
      expectedAttendanceVersion: internship.attendanceVersion,
      correlationId: randomUUID(),
    });
  }

  async function rowsFor(intern: { userId: string; internshipId: string }) {
    const where = { internshipId: intern.internshipId };
    const requestIds = (await prisma.correctionRequest.findMany({ where, select: { id: true } })).map((r) => r.id);
    const byRequest = { correctionRequestId: { in: requestIds } };
    return {
      user: await prisma.user.count({ where: { id: intern.userId } }),
      account: await prisma.account.count({ where: { userId: intern.userId } }),
      session: await prisma.session.count({ where: { userId: intern.userId } }),
      link: await prisma.verification.count({ where: { identifier: `setup:${intern.userId}` } }),
      internship: await prisma.internship.count({ where: { id: intern.internshipId } }),
      assignment: await prisma.internshipAssignment.count({ where }),
      attendance: await prisma.attendanceSession.count({ where }),
      scan: await prisma.attendanceScan.count({ where }),
      intent: await prisma.scanIntent.count({ where: { actorId: intern.userId } }),
      receipt: await prisma.scanReceipt.count({ where: { actorId: intern.userId } }),
      request: requestIds.length,
      review: await prisma.hrReview.count({ where: byRequest }),
      comment: await prisma.correctionComment.count({ where: byRequest }),
      assessment: await prisma.jevAssessment.count({ where: byRequest }),
      job: await prisma.reviewJob.count({ where: byRequest }),
      revision: await prisma.attendanceRevision.count({ where: { session: { internshipId: intern.internshipId } } }),
    };
  }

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
    accounts = await import("@/modules/accounts");
    attendance = await import("@/modules/attendance");
    corrections = await import("@/modules/corrections");
    audit = await import("@/modules/audit");
    const { signQrCredential } = await import("@/lib/qr/signer");

    ids.office = (
      await prisma.office.create({
        data: { name: `Delete Office ${tag}`, timezone: "Asia/Manila", ...office, geofenceRadiusMeters: 75, maxAccuracyMeters: 35, configVersion: 1 },
      })
    ).id;
    ids.department = (await prisma.department.create({ data: { name: `Delete Dept ${tag}`, active: true } })).id;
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
    ids.in = (
      await prisma.qrCheckpoint.create({
        data: { officeId: ids.office, name: "Entrance", action: "TIME_IN", credentialVersion: 1, credentialExpiresAtUtc: expiresAt, active: true },
      })
    ).id;
    inToken = await signQrCredential(
      { iss: "trchr:office", aud: "trchr:attendance", kid: "k1", checkpointId: ids.in, action: "TIME_IN", credentialVersion: 1, expiresAtUtc: expiresAt },
      secret,
    );
    ids.hr = (
      await prisma.user.create({
        data: { email: `hr-del-${tag}@example.test`, name: "Delete HR", role: "HR", status: "ACTIVE", emailVerified: true },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("removes everything that belongs to the intern and nothing else", async () => {
    const gone = await makeIntern("Gone Intern");
    const kept = await makeIntern("Kept Intern");
    await giveHistory(gone);
    await giveHistory(kept);
    const keptBefore = await rowsFor(kept);
    const goneBefore = await rowsFor(gone);
    expect(goneBefore).toMatchObject({ scan: 1, attendance: 2, request: 1, review: 1, comment: 1, assessment: 1, revision: 1 });

    const result = await accounts.deleteIntern({
      actorId: ids.hr,
      targetUserId: gone.userId,
      confirmName: "  gone intern ",
      correlationId: randomUUID(),
    });

    expect(result).toEqual({ name: "Gone Intern" });
    expect(Object.values(await rowsFor(gone)).every((count) => count === 0)).toBe(true);
    expect(await rowsFor(kept)).toEqual(keptBefore);
  });

  it("keeps the audit trail readable", async () => {
    const gone = await makeIntern("Audit Intern");
    await giveHistory(gone);
    await accounts.deleteIntern({ actorId: ids.hr, targetUserId: gone.userId, confirmName: "Audit Intern", correlationId: randomUUID() });

    const page = await audit.listAuditEntries({ query: "Audit Intern" });
    // Entries carry the plain-English label, not the raw action code.
    const deleted = page.entries.find((entry) => entry.action === formatAuditAction("intern.deleted"));
    expect(deleted?.change).toContain("Deleted Audit Intern");
    expect(deleted?.change).toMatch(/1 scan/);
    expect(deleted?.actor.name).toBe("Delete HR");
    // The profile is gone, so the record has no link to a missing page.
    expect(deleted?.record.href).toBeUndefined();

    // What the intern did themselves now shows as a deleted intern, not as the system.
    const own = await prisma.auditEvent.findMany({ where: { resourceId: { not: null }, afterValues: { path: ["actorLabel"], equals: "Deleted intern" } } });
    expect(own.length).toBeGreaterThan(0);
    const all = await audit.listAuditEntries({ limit: 500 });
    const ownEntry = all.entries.find((entry) => entry.id === own[0]!.id);
    expect(ownEntry?.actor.name).toBe("Deleted intern");
    expect(ownEntry?.change).not.toContain("actorLabel");
  });

  it("removes the intern's email addresses from older audit rows", async () => {
    const intern = await makeIntern("Email Intern");
    const oldEmail = (await prisma.user.findUniqueOrThrow({ where: { id: intern.userId } })).email;
    const newEmail = `email-intern-new-${tag}@example.test`;
    await accounts.updateIntern({ actorId: ids.hr, targetUserId: intern.userId, email: newEmail, correlationId: randomUUID() });
    const mentions = async () =>
      (await prisma.auditEvent.findMany()).filter((row) =>
        [oldEmail, newEmail].some((address) => JSON.stringify([row.beforeValues, row.afterValues]).includes(address)),
      );
    expect((await mentions()).length).toBeGreaterThan(0);

    // Someone else's row holding a longer address that contains this one must stay as it was.
    const other = await prisma.auditEvent.create({
      data: {
        action: "account.intern_identity_updated",
        resourceType: "user",
        resourceId: randomUUID(),
        afterValues: { email: `d${newEmail}`, summary: "Someone else" },
        correlationId: randomUUID(),
      },
    });

    await accounts.deleteIntern({ actorId: ids.hr, targetUserId: intern.userId, confirmName: "Email Intern", correlationId: randomUUID() });

    // Only the other person's row still contains the text.
    expect((await mentions()).map((row) => row.id)).toEqual([other.id]);
    expect((await prisma.auditEvent.findUniqueOrThrow({ where: { id: other.id } })).afterValues).toEqual({
      email: `d${newEmail}`,
      summary: "Someone else",
    });
  });

  it("answers a delete that races with the intern's own activity without a server error", async () => {
    const intern = await makeIntern("Busy Intern");
    // A row added while the delete waits for its locks must not crash it.
    const [result] = await Promise.allSettled([
      accounts.deleteIntern({ actorId: ids.hr, targetUserId: intern.userId, confirmName: "Busy Intern", correlationId: randomUUID() }),
      attendance
        .createScanIntent({ actorId: intern.userId, qrToken: inToken, correlationId: randomUUID() })
        .catch(() => null),
    ]);
    if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "INTERN_BUSY" });
    else expect(await prisma.user.count({ where: { id: intern.userId } })).toBe(0);
  });

  it("refuses a wrong name, an HR account and an unknown id", async () => {
    const intern = await makeIntern("Careful Intern");
    await expect(
      accounts.deleteIntern({ actorId: ids.hr, targetUserId: intern.userId, confirmName: "Careful", correlationId: randomUUID() }),
    ).rejects.toMatchObject({ code: "NAME_MISMATCH" });
    await expect(
      accounts.deleteIntern({ actorId: ids.hr, targetUserId: ids.hr, confirmName: "Delete HR", correlationId: randomUUID() }),
    ).rejects.toMatchObject({ code: "INTERN_NOT_FOUND" });
    await expect(
      accounts.deleteIntern({ actorId: ids.hr, targetUserId: randomUUID(), confirmName: "x", correlationId: randomUUID() }),
    ).rejects.toMatchObject({ code: "INTERN_NOT_FOUND" });
    expect((await rowsFor(intern)).user).toBe(1);
  });
});
