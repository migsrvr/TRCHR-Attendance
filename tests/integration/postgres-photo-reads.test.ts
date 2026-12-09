/**
 * Scan photos live inside attendance_scan.location_evidence. The session drawer,
 * the correction review and the scan save need only a few small fields from it,
 * so they must not read the whole column. The photo route reads just one photo.
 *
 * Runs only when TEST_DATABASE_URL points to a migrated throwaway database.
 */

import { randomUUID } from "node:crypto";

import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { signQrCredential } from "@/lib/qr/signer";
import { officeDateIso } from "@/lib/ui/format";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/auth/session", () => ({
  requireApiCan: vi.fn().mockResolvedValue({ userId: "hr-1", role: "HR", status: "ACTIVE" }),
}));

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_INTEGRATION = Boolean(TEST_DB_URL && TEST_DB_URL.trim().length > 0);

const SELFIE_BASE64 = "/9j/4AAQSkZJRgABAQ" + "A".repeat(4_000) + "==";
const WALL_BASE64 = "/9j/2wBDAAMCAgMCAg" + "B".repeat(4_000) + "==";

/**
 * True when a query sends the whole location_evidence column back: as a selected
 * column, or in an INSERT/UPDATE's RETURNING list. Paths such as
 * `location_evidence->'distanceMeters'` or `#>` filters do not count.
 */
function readsWholeEvidence(sql: string): boolean {
  const flat = sql.replace(/"/g, "");
  const part = /^\s*(INSERT|UPDATE)\b/i.test(flat) ? (flat.split(/\bRETURNING\b/i)[1] ?? "") : flat;
  return /location_evidence(?!\s*(->|#>))/.test(part);
}

describe.skipIf(!RUN_INTEGRATION)("PostgreSQL photo reads", () => {
  const tag = randomUUID().slice(0, 8);
  const qrSecret = "test-integration-qr-signing-secret-32chars!!";
  const OFFICE_LAT = 14.5547;
  const OFFICE_LNG = 121.0244;
  const OFFICE_RADIUS = 75;

  const queries: string[] = [];
  let prisma: (typeof import("@/lib/db"))["prisma"];
  let attendance: typeof import("@/modules/attendance");
  let corrections: typeof import("@/modules/corrections");
  let photoRoute: typeof import("@/app/api/v1/hr/scans/[id]/photo/route");

  let officeId = "";
  let departmentId = "";
  let policyId = "";
  let checkpointId = "";
  let qrToken = "";
  const userIds: string[] = [];
  const internshipIds: string[] = [];

  let internId = "";
  let sessionId = "";
  let correctionId = "";
  let photoScanId = "";
  let plainScanId = "";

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

  function wholeEvidenceReads(): string[] {
    return queries.filter(readsWholeEvidence);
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

    // The app reuses a client found on globalThis; this one records every query.
    const logged = new PrismaClient({
      datasources: { db: { url: TEST_DB_URL } },
      log: [{ emit: "event", level: "query" }],
    });
    logged.$on("query", (event) => {
      queries.push(event.query);
    });
    (globalThis as unknown as { prisma?: unknown }).prisma = logged;

    prisma = (await import("@/lib/db")).prisma;
    expect(prisma).toBe(logged);
    attendance = await import("@/modules/attendance");
    corrections = await import("@/modules/corrections");
    photoRoute = await import("@/app/api/v1/hr/scans/[id]/photo/route");

    officeId = (
      await prisma.office.create({
        data: {
          name: `Photo Office ${tag}`,
          timezone: "Asia/Manila",
          latitude: OFFICE_LAT,
          longitude: OFFICE_LNG,
          geofenceRadiusMeters: OFFICE_RADIUS,
          maxAccuracyMeters: 25,
        },
      })
    ).id;
    departmentId = (await prisma.department.create({ data: { name: `Photo Dept ${tag}`, active: true } })).id;
    policyId = (
      await prisma.attendancePolicyVersion.create({
        data: {
          officeId,
          version: 1,
          status: "PUBLISHED",
          effectiveFromUtc: new Date("2025-01-01T00:00:00Z"),
          publishedAtUtc: new Date("2025-01-01T00:00:00Z"),
          scheduleRules: { workdays: [1, 2, 3, 4, 5, 6, 0], windows: [{ startMinutes: 0, endMinutes: 1439 }] },
          breakRules: [],
          creditRules: { roundingMode: "NEAREST_HALF_UP", roundingUnitMinutes: 15, dailyCapMinutes: 480 },
        },
      })
    ).id;
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    checkpointId = (
      await prisma.qrCheckpoint.create({
        data: { officeId, name: "Lobby", action: "TIME_IN", credentialVersion: 1, credentialExpiresAtUtc: expiresAt, active: true },
      })
    ).id;
    qrToken = await signQrCredential(
      {
        iss: "trchr:office",
        aud: "trchr:attendance",
        kid: "k1",
        checkpointId,
        action: "TIME_IN",
        credentialVersion: 1,
        expiresAtUtc: expiresAt,
      },
      qrSecret,
    );

    // One office day: a session with a scan with both photos and a scan without any.
    const intern = await newIntern("drawer");
    internId = intern.userId;
    const timeIn = new Date(Date.now() - 60 * 60 * 1000);
    const timeOut = new Date(Date.now() - 30 * 60 * 1000);
    sessionId = (
      await prisma.attendanceSession.create({
        data: {
          internshipId: intern.internshipId,
          policyVersionId: policyId,
          attendanceDate: new Date(`${officeDateIso(timeIn, "Asia/Manila")}T00:00:00Z`),
          effectiveTimeInUtc: timeIn,
          effectiveTimeOutUtc: timeOut,
          status: "COMPLETE",
          version: 2,
          timezoneSnapshot: "Asia/Manila",
          departmentIdSnapshot: departmentId,
        },
      })
    ).id;
    photoScanId = (
      await prisma.attendanceScan.create({
        data: {
          internshipId: intern.internshipId,
          checkpointId,
          sessionId,
          receivedAtUtc: timeIn,
          validationStatus: "ACCEPTED",
          validationFlags: {},
          actionSnapshot: "TIME_IN",
          locationEvidence: {
            latitude: OFFICE_LAT,
            longitude: OFFICE_LNG,
            accuracyMeters: 8.4,
            distanceMeters: 12.6,
            geofenceRadiusMeters: 60,
            selfieDataUrl: `data:image/jpeg;base64,${SELFIE_BASE64}`,
            selfieSha256: "ab".repeat(32),
            wallPosterDataUrl: `data:image/jpeg;base64,${WALL_BASE64}`,
            wallPosterSha256: "cd".repeat(32),
          },
        },
        select: { id: true },
      })
    ).id;
    plainScanId = (
      await prisma.attendanceScan.create({
        data: {
          internshipId: intern.internshipId,
          checkpointId,
          sessionId,
          receivedAtUtc: timeOut,
          validationStatus: "ACCEPTED",
          validationFlags: {},
          actionSnapshot: "TIME_OUT",
          locationEvidence: { latitude: OFFICE_LAT, longitude: OFFICE_LNG, distanceMeters: 30, selfieDataUrl: "" },
        },
        select: { id: true },
      })
    ).id;
    correctionId = (
      await prisma.correctionRequest.create({
        data: {
          internshipId: intern.internshipId,
          sessionId,
          baseSessionVersion: 2,
          clientRequestId: randomUUID(),
          payloadHash: "photo-reads",
          attendanceDate: new Date(`${officeDateIso(timeIn, "Asia/Manila")}T00:00:00Z`),
          proposedTimeOutUtc: timeOut,
          reason: "Left later than the scan shows.",
        },
        select: { id: true },
      })
    ).id;
  });

  beforeEach(() => {
    queries.length = 0;
  });

  afterAll(async () => {
    if (!prisma) return;
    if (correctionId) await prisma.correctionRequest.deleteMany({ where: { id: correctionId } });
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
    if (officeId) {
      await prisma.qrCheckpoint.deleteMany({ where: { officeId } });
      await prisma.attendancePolicyVersion.deleteMany({ where: { officeId } });
      await prisma.office.delete({ where: { id: officeId } }).catch(() => undefined);
    }
    if (departmentId) await prisma.department.delete({ where: { id: departmentId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("knows a whole-column read when it sees one", async () => {
    await prisma.attendanceScan.findUnique({ where: { id: plainScanId } });
    expect(wholeEvidenceReads()).not.toHaveLength(0);
  });

  it("session drawer shows the same scan details without reading the photos", async () => {
    const vm = await attendance.listSessionsByDay({ internId, session: sessionId });

    expect(vm.selected?.scans).toEqual([
      expect.objectContaining({
        id: photoScanId,
        action: "IN",
        distanceM: 13,
        accepted: true,
        photoDataUrl: `/api/v1/hr/scans/${photoScanId}/photo?kind=selfie`,
        wallPosterDataUrl: `/api/v1/hr/scans/${photoScanId}/photo?kind=wall`,
        photoSha256: "ab".repeat(32),
      }),
      expect.objectContaining({ id: plainScanId, action: "OUT", distanceM: 30, accepted: true }),
    ]);
    const plain = vm.selected!.scans[1]!;
    expect(plain.photoDataUrl).toBeUndefined();
    expect(plain.wallPosterDataUrl).toBeUndefined();
    expect(plain.photoSha256).toBeUndefined();
    expect(wholeEvidenceReads()).toEqual([]);
  });

  it("correction review shows the same scan evidence without reading the photos", async () => {
    const vm = await corrections.getCorrectionForReview(correctionId);

    expect(vm?.evidence).toEqual([
      {
        action: "Time in",
        time: expect.any(String),
        qrLabel: "Lobby · IN",
        distanceM: 13,
        radiusM: 60,
        accuracyM: 8,
        accepted: true,
        refusalReason: undefined,
        photoDataUrl: `/api/v1/hr/scans/${photoScanId}/photo?kind=selfie`,
        wallPosterDataUrl: `/api/v1/hr/scans/${photoScanId}/photo?kind=wall`,
        photoSha256: "ab".repeat(32),
        securityWarnings: undefined,
      },
      {
        action: "Time out",
        time: expect.any(String),
        qrLabel: "Lobby · OUT",
        distanceM: 30,
        radiusM: OFFICE_RADIUS,
        accuracyM: 0,
        accepted: true,
        refusalReason: undefined,
        photoDataUrl: undefined,
        wallPosterDataUrl: undefined,
        photoSha256: undefined,
        securityWarnings: undefined,
      },
    ]);
    expect(wholeEvidenceReads()).toEqual([]);
  });

  it("scan save still compares with the previous scan's location, without reading its photos", async () => {
    const intern = await newIntern("save");
    const at = { latitude: OFFICE_LAT + 0.0001, longitude: OFFICE_LNG, accuracyMeters: 9.5 };
    // A refused earlier try at exactly the same spot, with photos.
    await prisma.attendanceScan.create({
      data: {
        internshipId: intern.internshipId,
        checkpointId,
        receivedAtUtc: new Date(Date.now() - 5 * 60 * 1000),
        validationStatus: "REJECTED",
        validationFlags: { code: "LOCATION_STALE" },
        actionSnapshot: "TIME_IN",
        locationEvidence: { ...at, selfieDataUrl: `data:image/jpeg;base64,${SELFIE_BASE64}` },
      },
      select: { id: true },
    });

    const intent = await attendance.createScanIntent({ actorId: intern.userId, qrToken, correlationId: randomUUID() });
    queries.length = 0;
    const result = await attendance.submitScan({
      actorId: intern.userId,
      intentId: intent.intentId,
      requestKey: randomUUID(),
      location: { ...at, capturedAtUtc: new Date() },
      correlationId: randomUUID(),
    });
    const wholeReadsDuringSave = wholeEvidenceReads();

    expect(result.httpStatus).toBe(201);
    const saved = await prisma.attendanceScan.findFirstOrThrow({
      where: { internshipId: intern.internshipId, validationStatus: "ACCEPTED" },
      select: { validationFlags: true },
    });
    expect(saved.validationFlags).toMatchObject({ gpsWarnings: ["ZERO_JITTER_COORDINATES"] });
    expect(wholeReadsDuringSave).toEqual([]);
  });

  async function getPhoto(id: string, kind?: string) {
    const query = kind ? `?kind=${kind}` : "";
    return photoRoute.GET(new Request(`http://localhost:3000/api/v1/hr/scans/${id}/photo${query}`), {
      params: Promise.resolve({ id }),
    });
  }

  it("photo route returns the photo asked for, reading only that photo", async () => {
    const selfie = await getPhoto(photoScanId, "selfie");
    expect(selfie.status).toBe(200);
    expect(selfie.headers.get("content-type")).toBe("image/jpeg");
    expect(selfie.headers.get("cache-control")).toBe("private, max-age=300");
    expect(selfie.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await selfie.arrayBuffer())).toEqual(Buffer.from(SELFIE_BASE64, "base64"));

    const wall = await getPhoto(photoScanId, "wall");
    expect(wall.status).toBe(200);
    expect(Buffer.from(await wall.arrayBuffer())).toEqual(Buffer.from(WALL_BASE64, "base64"));

    // No kind means the selfie, as before.
    const fallback = await getPhoto(photoScanId);
    expect(Buffer.from(await fallback.arrayBuffer())).toEqual(Buffer.from(SELFIE_BASE64, "base64"));

    expect(wholeEvidenceReads()).toEqual([]);
  });

  it("photo route says not found for a missing photo or scan", async () => {
    expect((await getPhoto(plainScanId, "selfie")).status).toBe(404);
    expect((await getPhoto(plainScanId, "wall")).status).toBe(404);
    expect((await getPhoto(randomUUID(), "selfie")).status).toBe(404);
  });
});
