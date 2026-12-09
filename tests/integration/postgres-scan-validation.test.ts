/**
 * Scan validation against a real PostgreSQL database: location refusals,
 * intent rules and poster changes between the scan and the save.
 *
 * Runs only when TEST_DATABASE_URL points to a migrated throwaway database.
 */

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { signQrCredential } from "@/lib/qr/signer";

// The profile reads cached office data; outside Next.js the cache just calls through.
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_INTEGRATION = Boolean(TEST_DB_URL && TEST_DB_URL.trim().length > 0);

/** About 1 m of latitude, in degrees. */
const METER = 1 / 111_320;

describe.skipIf(!RUN_INTEGRATION)("PostgreSQL scan validation", () => {
  const tag = randomUUID().slice(0, 8);
  const qrSecret = "test-integration-qr-signing-secret-32chars!!";
  const OFFICE_LAT = 14.5547;
  const OFFICE_LNG = 121.0244;

  let prisma: (typeof import("@/lib/db"))["prisma"];
  let createScanIntent: (typeof import("@/modules/attendance"))["createScanIntent"];
  let submitScan: (typeof import("@/modules/attendance"))["submitScan"];
  let getInternProfile: (typeof import("@/modules/accounts"))["getInternProfile"];

  let officeId = "";
  let otherOfficeId = "";
  let departmentId = "";
  let inCheckpointId = "";
  let inQrToken = "";
  const userIds: string[] = [];
  const internshipIds: string[] = [];

  async function newIntern(label: string) {
    const user = await prisma.user.create({
      data: {
        email: `${label}-${tag}-${randomUUID().slice(0, 6)}@example.test`,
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
        requiredMinutes: 24_000,
        startDate: new Date("2025-01-01T00:00:00Z"),
        endDate: new Date("2030-12-31T00:00:00Z"),
        status: "ACTIVE",
      },
    });
    userIds.push(user.id);
    internshipIds.push(internship.id);
    return { userId: user.id, internshipId: internship.id };
  }

  function at(metersNorth: number, accuracyMeters: number) {
    return {
      latitude: OFFICE_LAT + metersNorth * METER,
      longitude: OFFICE_LNG,
      accuracyMeters,
      capturedAtUtc: new Date(),
    };
  }

  async function timeIn(actorId: string, location = at(0, 10)) {
    const intent = await createScanIntent({ actorId, qrToken: inQrToken, correlationId: randomUUID() });
    return submitScan({
      actorId,
      intentId: intent.intentId,
      requestKey: randomUUID(),
      location,
      correlationId: randomUUID(),
    });
  }

  function errorCode(body: unknown): string | undefined {
    return (body as { error?: { code?: string } }).error?.code;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.QR_SIGNING_KEY_SECRET = qrSecret;
    // Prisma loads .env, whose keyring would otherwise win over the secret above.
    process.env.QR_SIGNING_KEYS_JSON = "";
    process.env.QR_ACTIVE_KID = "k1";
    process.env.QR_ISSUER = "trchr:office";
    process.env.QR_AUDIENCE = "trchr:attendance";
    process.env.JEV_MODE = "stub";

    prisma = (await import("@/lib/db")).prisma;
    const attendance = await import("@/modules/attendance");
    createScanIntent = attendance.createScanIntent;
    submitScan = attendance.submitScan;
    getInternProfile = (await import("@/modules/accounts")).getInternProfile;

    const office = await prisma.office.create({
      data: {
        name: `Validation Office ${tag}`,
        timezone: "Asia/Manila",
        latitude: OFFICE_LAT,
        longitude: OFFICE_LNG,
        geofenceRadiusMeters: 60,
        maxAccuracyMeters: 25,
      },
    });
    officeId = office.id;
    const otherOffice = await prisma.office.create({
      data: {
        name: `Other Office ${tag}`,
        timezone: "Asia/Manila",
        latitude: OFFICE_LAT + 0.1,
        longitude: OFFICE_LNG,
        geofenceRadiusMeters: 60,
        maxAccuracyMeters: 25,
      },
    });
    otherOfficeId = otherOffice.id;
    departmentId = (await prisma.department.create({ data: { name: `Validation Dept ${tag}`, active: true } })).id;

    await prisma.attendancePolicyVersion.create({
      data: {
        officeId,
        version: 1,
        status: "PUBLISHED",
        effectiveFromUtc: new Date("2025-01-01T00:00:00Z"),
        publishedAtUtc: new Date("2025-01-01T00:00:00Z"),
        scheduleRules: { workdays: [1, 2, 3, 4, 5, 6, 0], windows: [{ startMinutes: 480, endMinutes: 1140 }] },
        breakRules: [],
        creditRules: { roundingMode: "NEAREST_HALF_UP", roundingUnitMinutes: 15, dailyCapMinutes: 480 },
      },
    });

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    inCheckpointId = (
      await prisma.qrCheckpoint.create({
        data: { officeId, name: "Lobby", action: "TIME_IN", credentialVersion: 1, credentialExpiresAtUtc: expiresAt, active: true },
      })
    ).id;
    inQrToken = await signQrCredential(
      {
        iss: "trchr:office",
        aud: "trchr:attendance",
        kid: "k1",
        checkpointId: inCheckpointId,
        action: "TIME_IN",
        credentialVersion: 1,
        expiresAtUtc: expiresAt,
      },
      qrSecret,
    );
  });

  afterAll(async () => {
    if (!prisma) return;
    if (internshipIds.length > 0) {
      await prisma.attendanceScan.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.scanIntent.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.attendanceSession.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.internship.deleteMany({ where: { id: { in: internshipIds } } });
    }
    if (userIds.length > 0) {
      await prisma.scanReceipt.deleteMany({ where: { actorId: { in: userIds } } });
      await prisma.auditEvent.deleteMany({ where: { actorId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    for (const id of [officeId, otherOfficeId].filter(Boolean)) {
      await prisma.qrCheckpoint.deleteMany({ where: { officeId: id } });
      await prisma.attendancePolicyVersion.deleteMany({ where: { officeId: id } });
      await prisma.office.delete({ where: { id } }).catch(() => undefined);
    }
    if (departmentId) await prisma.department.delete({ where: { id: departmentId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("refuses a scan 2 km away and keeps the attempt for HR, with no session", async () => {
    const intern = await newIntern("far");
    const result = await timeIn(intern.userId, at(2_000, 10));

    expect(result.httpStatus).toBe(422);
    expect(errorCode(result.body)).toBe("OUTSIDE_GEOFENCE");
    const scans = await prisma.attendanceScan.findMany({ where: { internshipId: intern.internshipId } });
    expect(scans).toHaveLength(1);
    expect(scans[0]).toMatchObject({ validationStatus: "REJECTED", sessionId: null });
    expect(scans[0]?.validationFlags).toMatchObject({ code: "OUTSIDE_GEOFENCE" });
    expect(await prisma.attendanceSession.count({ where: { internshipId: intern.internshipId } })).toBe(0);
  });

  it("calls a fix whose accuracy circle crosses the edge uncertain, not accepted", async () => {
    const intern = await newIntern("edge");
    // 50 m away with ±15 m: 65 m > 60 m radius, but 35 m < 60 m.
    const result = await timeIn(intern.userId, at(50, 15));

    expect(result.httpStatus).toBe(422);
    expect(errorCode(result.body)).toBe("LOCATION_UNCERTAIN");
    const scan = await prisma.attendanceScan.findFirstOrThrow({ where: { internshipId: intern.internshipId } });
    expect(scan.validationStatus).toBe("UNCERTAIN");
  });

  it("accepts a fix whose whole accuracy circle is inside the radius", async () => {
    const intern = await newIntern("near");
    const result = await timeIn(intern.userId, at(40, 15));
    expect(result.httpStatus).toBe(201);
  });

  it("refuses an expired intent", async () => {
    const intern = await newIntern("expired");
    const intent = await createScanIntent({ actorId: intern.userId, qrToken: inQrToken, correlationId: randomUUID() });
    await prisma.scanIntent.update({ where: { id: intent.intentId }, data: { expiresAtUtc: new Date(Date.now() - 1_000) } });

    const result = await submitScan({
      actorId: intern.userId,
      intentId: intent.intentId,
      requestKey: randomUUID(),
      location: at(0, 10),
      correlationId: randomUUID(),
    });
    expect(result.httpStatus).toBe(409);
    expect(errorCode(result.body)).toBe("INTENT_EXPIRED");
  });

  it("refuses another intern's intent", async () => {
    const owner = await newIntern("owner");
    const other = await newIntern("other");
    const intent = await createScanIntent({ actorId: owner.userId, qrToken: inQrToken, correlationId: randomUUID() });

    await expect(
      submitScan({
        actorId: other.userId,
        intentId: intent.intentId,
        requestKey: randomUUID(),
        location: at(0, 10),
        correlationId: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "INTENT_NOT_FOUND" });
  });

  it("uses an intent once, even when two saves with different keys race", async () => {
    const intern = await newIntern("race");
    const intent = await createScanIntent({ actorId: intern.userId, qrToken: inQrToken, correlationId: randomUUID() });
    const send = () =>
      submitScan({
        actorId: intern.userId,
        intentId: intent.intentId,
        requestKey: randomUUID(),
        location: at(2_000, 10),
        correlationId: randomUUID(),
      });

    const results = await Promise.all([send(), send()]);
    expect(results.map((r) => errorCode(r.body)).sort()).toEqual(["INTENT_CONSUMED", "OUTSIDE_GEOFENCE"]);
    expect(await prisma.attendanceScan.count({ where: { internshipId: intern.internshipId } })).toBe(1);

    const third = await send();
    expect(errorCode(third.body)).toBe("INTENT_CONSUMED");
  });

  it("refuses the save when the poster is revoked or rotated after the scan", async () => {
    const intern = await newIntern("poster");
    for (const change of [{ active: false }, { credentialVersion: { increment: 1 } }] as const) {
      await prisma.qrCheckpoint.update({ where: { id: inCheckpointId }, data: { active: true, credentialVersion: 1 } });
      const intent = await createScanIntent({ actorId: intern.userId, qrToken: inQrToken, correlationId: randomUUID() });
      await prisma.qrCheckpoint.update({ where: { id: inCheckpointId }, data: change });

      const result = await submitScan({
        actorId: intern.userId,
        intentId: intent.intentId,
        requestKey: randomUUID(),
        location: at(0, 10),
        correlationId: randomUUID(),
      });
      expect(result.httpStatus).toBe(422);
      expect(errorCode(result.body)).toBe("QR_REVOKED");
    }
    await prisma.qrCheckpoint.update({ where: { id: inCheckpointId }, data: { active: true, credentialVersion: 1 } });
  });

  it("refuses the save when the poster no longer belongs to the intern's office", async () => {
    const intern = await newIntern("moved");
    const intent = await createScanIntent({ actorId: intern.userId, qrToken: inQrToken, correlationId: randomUUID() });
    await prisma.qrCheckpoint.update({ where: { id: inCheckpointId }, data: { officeId: otherOfficeId } });
    try {
      const result = await submitScan({
        actorId: intern.userId,
        intentId: intent.intentId,
        requestKey: randomUUID(),
        location: at(0, 10),
        correlationId: randomUUID(),
      });
      expect(result.httpStatus).toBe(422);
      expect(errorCode(result.body)).toBe("QR_REVOKED");
    } finally {
      await prisma.qrCheckpoint.update({ where: { id: inCheckpointId }, data: { officeId } });
    }
  });

  it("shows HR each refused scan with its real reason, even with no sessions yet", async () => {
    const intern = await newIntern("refused");
    await timeIn(intern.userId, at(2_000, 10));
    await timeIn(intern.userId, at(0, 0.3)); // accuracy no real phone reports

    const profile = await getInternProfile(intern.userId);
    expect(profile?.stats?.rejectedScans).toBe(2);
    expect(profile?.stats?.refusedScans.map((s) => s.reason)).toEqual(["Location looked faked", "Outside office area"]);
    expect(profile?.stats?.refusedScans[1]?.accuracyM).toBe(10);
    expect(profile?.stats?.refusedScans[1]?.distanceM).toBeGreaterThan(1_990);
  });

  it("refuses a Time in saved after the internship has ended", async () => {
    const intern = await newIntern("ended");
    const intent = await createScanIntent({ actorId: intern.userId, qrToken: inQrToken, correlationId: randomUUID() });
    // The internship ends between the scan and the save (as at midnight on the last day).
    await prisma.internship.update({
      where: { id: intern.internshipId },
      data: { endDate: new Date("2025-06-30T00:00:00Z") },
    });

    const result = await submitScan({
      actorId: intern.userId,
      intentId: intent.intentId,
      requestKey: randomUUID(),
      location: at(0, 10),
      correlationId: randomUUID(),
    });
    expect(result.httpStatus).toBe(409);
    expect(errorCode(result.body)).toBe("INTERNSHIP_ENDED");
    expect(await prisma.attendanceSession.count({ where: { internshipId: intern.internshipId } })).toBe(0);
  });
});
