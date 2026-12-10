/**
 * Office Wi-Fi check against a real PostgreSQL database: HR saves the office
 * network, a scan from elsewhere is saved but flagged, HR sees it in Needs you
 * and marks it checked.
 *
 * Runs only when TEST_DATABASE_URL points to a migrated throwaway database.
 */

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { signQrCredential } from "@/lib/qr/signer";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_INTEGRATION = Boolean(TEST_DB_URL && TEST_DB_URL.trim().length > 0);

describe.skipIf(!RUN_INTEGRATION)("PostgreSQL office network check", () => {
  const tag = randomUUID().slice(0, 8);
  const qrSecret = "test-integration-qr-signing-secret-32chars!!";
  const OFFICE_LAT = 14.5547;
  const OFFICE_LNG = 121.0244;
  const OFFICE_IP = "203.0.113.7";

  let prisma: (typeof import("@/lib/db"))["prisma"];
  let attendance: typeof import("@/modules/attendance");
  let checks: typeof import("@/modules/attendance/scan-checks");
  let offices: typeof import("@/modules/offices");
  let countWaitingOnHr: (typeof import("@/modules/corrections"))["countWaitingOnHr"];

  let officeId = "";
  let departmentId = "";
  let hrUserId = "";
  let inQrToken = "";
  let outQrToken = "";
  const userIds: string[] = [];
  const internshipIds: string[] = [];

  async function newIntern(label: string) {
    const user = await prisma.user.create({
      data: { email: `${label}-${tag}@example.test`, name: `${label} ${tag}`, role: "INTERN", status: "ACTIVE", emailVerified: true },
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
    return { userId: user.id, internshipId: internship.id, name: user.name };
  }

  async function scan(actorId: string, qrToken: string, options: { clientIp?: string; metersNorth?: number } = {}) {
    const intent = await attendance.createScanIntent({ actorId, qrToken, correlationId: randomUUID() });
    return attendance.submitScan({
      actorId,
      intentId: intent.intentId,
      requestKey: randomUUID(),
      location: {
        latitude: OFFICE_LAT + (options.metersNorth ?? 0) / 111_320,
        longitude: OFFICE_LNG,
        accuracyMeters: 10,
        capturedAtUtc: new Date(),
      },
      ...(options.clientIp ? { clientIp: options.clientIp } : {}),
      correlationId: randomUUID(),
    });
  }

  async function lastAcceptedFlags(internshipId: string) {
    const row = await prisma.attendanceScan.findFirstOrThrow({
      where: { internshipId, validationStatus: "ACCEPTED" },
      orderBy: { receivedAtUtc: "desc" },
    });
    return { id: row.id, flags: row.validationFlags as Record<string, unknown> };
  }

  async function setNetworks(allowedNetworks: string[]) {
    const office = await prisma.office.findUniqueOrThrow({ where: { id: officeId } });
    return offices.updateOfficeSettings({
      actorId: hrUserId,
      officeId,
      expectedConfigVersion: office.configVersion,
      radiusM: office.geofenceRadiusMeters,
      maxAccuracyM: office.maxAccuracyMeters,
      allowedNetworks,
      correlationId: randomUUID(),
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.QR_SIGNING_KEY_SECRET = qrSecret;
    process.env.QR_SIGNING_KEYS_JSON = "";
    process.env.QR_ACTIVE_KID = "k1";
    process.env.QR_ISSUER = "trchr:office";
    process.env.QR_AUDIENCE = "trchr:attendance";
    process.env.JEV_MODE = "stub";

    prisma = (await import("@/lib/db")).prisma;
    attendance = await import("@/modules/attendance");
    checks = await import("@/modules/attendance/scan-checks");
    offices = await import("@/modules/offices");
    countWaitingOnHr = (await import("@/modules/corrections")).countWaitingOnHr;

    officeId = (
      await prisma.office.create({
        data: {
          name: `Network Office ${tag}`,
          timezone: "Asia/Manila",
          latitude: OFFICE_LAT,
          longitude: OFFICE_LNG,
          geofenceRadiusMeters: 60,
          maxAccuracyMeters: 25,
        },
      })
    ).id;
    departmentId = (await prisma.department.create({ data: { name: `Network Dept ${tag}`, active: true } })).id;
    hrUserId = (
      await prisma.user.create({
        data: { email: `hr-${tag}@example.test`, name: "HR Network", role: "HR", status: "ACTIVE", emailVerified: true },
      })
    ).id;
    userIds.push(hrUserId);
    await prisma.attendancePolicyVersion.create({
      data: {
        officeId,
        version: 1,
        status: "PUBLISHED",
        effectiveFromUtc: new Date("2025-01-01T00:00:00Z"),
        publishedAtUtc: new Date("2025-01-01T00:00:00Z"),
        scheduleRules: { workdays: [1, 2, 3, 4, 5, 6, 0], windows: [{ startMinutes: 0, endMinutes: 1440 }] },
        breakRules: [],
        creditRules: { roundingMode: "NEAREST_HALF_UP", roundingUnitMinutes: 15, dailyCapMinutes: 480 },
      },
    });

    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    for (const action of ["TIME_IN", "TIME_OUT"] as const) {
      const cp = await prisma.qrCheckpoint.create({
        data: { officeId, name: "Lobby", action, credentialVersion: 1, credentialExpiresAtUtc: expiresAt, active: true },
      });
      const token = await signQrCredential(
        {
          iss: "trchr:office",
          aud: "trchr:attendance",
          kid: "k1",
          checkpointId: cp.id,
          action,
          credentialVersion: 1,
          expiresAtUtc: expiresAt,
        },
        qrSecret,
      );
      if (action === "TIME_IN") inQrToken = token;
      else outQrToken = token;
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    if (internshipIds.length > 0) {
      await prisma.attendanceScan.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.scanIntent.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.attendanceSession.deleteMany({ where: { internshipId: { in: internshipIds } } });
      await prisma.internship.deleteMany({ where: { id: { in: internshipIds } } });
    }
    await prisma.scanReceipt.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.auditEvent.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.qrCheckpoint.deleteMany({ where: { officeId } });
    await prisma.attendancePolicyVersion.deleteMany({ where: { officeId } });
    await prisma.office.delete({ where: { id: officeId } }).catch(() => undefined);
    await prisma.department.delete({ where: { id: departmentId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("refuses a network entry that is not an address or is too wide", async () => {
    await expect(setNetworks(["office wifi"])).rejects.toMatchObject({ code: "INVALID_NETWORK" });
    await expect(setNetworks(["203.0.0.0/8"])).rejects.toMatchObject({ code: "INVALID_NETWORK" });
  });

  it("does not flag anything while no office network is set", async () => {
    await setNetworks([]);
    const intern = await newIntern("nonet");
    expect((await scan(intern.userId, inQrToken, { clientIp: "198.51.100.9" })).httpStatus).toBe(201);
    expect((await lastAcceptedFlags(intern.internshipId)).flags.offNetwork).toBeUndefined();
  });

  it("saves the networks and records them, and whether the pin moved, in the audit log", async () => {
    await setNetworks([` ${OFFICE_IP} `, "2001:db8:abcd:12::/64"]);
    const office = await prisma.office.findUniqueOrThrow({ where: { id: officeId } });
    expect(office.allowedNetworks).toEqual([OFFICE_IP, "2001:db8:abcd:12::/64"]);

    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { action: "office.settings_updated", resourceId: officeId },
      orderBy: { occurredAtUtc: "desc" },
    });
    expect(audit.afterValues).toMatchObject({ allowedNetworks: [OFFICE_IP, "2001:db8:abcd:12::/64"], pinMoved: false });
    expect(JSON.stringify(audit.afterValues)).not.toContain(String(OFFICE_LAT));
  });

  it("credits a scan on the office network with no flag", async () => {
    const intern = await newIntern("onnet");
    expect((await scan(intern.userId, inQrToken, { clientIp: OFFICE_IP })).httpStatus).toBe(201);
    const { flags } = await lastAcceptedFlags(intern.internshipId);
    expect(flags.offNetwork).toBeUndefined();
    expect(flags.needsHrCheck).toBeUndefined();
  });

  it("credits a scan from another network but flags it for HR, who can mark it checked", async () => {
    const intern = await newIntern("offnet");
    const saved = await scan(intern.userId, inQrToken, { clientIp: "198.51.100.9" });
    expect(saved.httpStatus).toBe(201);
    expect(await prisma.attendanceSession.count({ where: { internshipId: intern.internshipId, status: "OPEN" } })).toBe(1);

    const { id: scanId, flags } = await lastAcceptedFlags(intern.internshipId);
    expect(flags).toMatchObject({ offNetwork: true, needsHrCheck: true });

    const waitingBefore = await countWaitingOnHr();
    // The overview shows the oldest six; other test files leave older items, so read the list itself.
    const item = (await checks.listFlaggedScanItems("Asia/Manila")).find((i) => i.internName === intern.name);
    expect(item).toMatchObject({ subject: "scan", detail: "Not on office Wi-Fi" });
    expect(item?.href).toContain("/hr/attendance?session=");
    // The overview builds with flagged scans in the list.
    expect((await attendance.getHrTodayOverview()).needsYou.length).toBeGreaterThan(0);

    await checks.markScanChecked({ actorId: hrUserId, scanId, correlationId: randomUUID() });
    const after = await lastAcceptedFlags(intern.internshipId);
    expect(after.flags).toMatchObject({ offNetwork: true, hrCheckedById: hrUserId });
    expect(after.flags.needsHrCheck).toBeUndefined();
    expect(await countWaitingOnHr()).toBe(waitingBefore - 1);
    expect((await checks.listFlaggedScanItems("Asia/Manila")).find((i) => i.internName === intern.name)).toBeUndefined();
    expect((await attendance.getHrTodayOverview()).needsYou.find((i) => i.id === scanId)).toBeUndefined();
    expect(
      await prisma.auditEvent.count({ where: { action: "attendance.scan_flag_checked", resourceId: scanId } }),
    ).toBe(1);

    // Checking twice is refused, not double-recorded.
    await expect(checks.markScanChecked({ actorId: hrUserId, scanId, correlationId: randomUUID() })).rejects.toMatchObject({
      code: "NOTHING_TO_CHECK",
    });
  });

  it("flags a scan that passed after refused tries the same day", async () => {
    const intern = await newIntern("tries");
    expect((await scan(intern.userId, inQrToken, { clientIp: OFFICE_IP, metersNorth: 2_000 })).httpStatus).toBe(422);
    expect((await scan(intern.userId, inQrToken, { clientIp: OFFICE_IP, metersNorth: 2_000 })).httpStatus).toBe(422);
    expect((await scan(intern.userId, inQrToken, { clientIp: OFFICE_IP })).httpStatus).toBe(201);

    const { flags } = await lastAcceptedFlags(intern.internshipId);
    expect(flags).toMatchObject({ triesBeforeSuccess: 2, needsHrCheck: true });
    expect(flags.offNetwork).toBeUndefined();
  });

  it("checks Time out against the network too", async () => {
    const intern = await newIntern("timeout");
    expect((await scan(intern.userId, inQrToken, { clientIp: OFFICE_IP })).httpStatus).toBe(201);
    expect((await scan(intern.userId, outQrToken, { clientIp: "2001:db8:ffff::1" })).httpStatus).toBe(201);
    const { flags } = await lastAcceptedFlags(intern.internshipId);
    expect(flags).toMatchObject({ offNetwork: true, needsHrCheck: true });
  });
});
