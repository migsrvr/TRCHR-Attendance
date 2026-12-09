/**
 * Setup pages against a real PostgreSQL database: Office and QR and Policies
 * load, policy drafts save and publish, checkpoints are added, rotated and
 * revoked, missing QR keys give a clear answer, and a database that is behind
 * the code (a migration not applied yet) does not take Setup down.
 *
 * Runs only when TEST_DATABASE_URL points to a migrated throwaway database.
 */

import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { PolicyRules } from "@/lib/ui/policy";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const RUN_INTEGRATION = Boolean(TEST_DB_URL && TEST_DB_URL.trim().length > 0);
const TIME_ZONE = "Asia/Manila";

function officeToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date());
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const RULES: PolicyRules = {
  workdays: [1, 2, 3, 4, 5],
  start: "08:00",
  end: "17:00",
  breakMinutes: 60,
  breakWindow: { start: "12:00", end: "13:00" },
  gapCountsTowardBreak: true,
  capMinutes: 480,
  rounding: "none",
};

describe.skipIf(!RUN_INTEGRATION)("PostgreSQL setup pages", () => {
  const tag = randomUUID().slice(0, 8);
  const qrSecret = "test-integration-qr-signing-secret-32chars!!";

  let prisma: (typeof import("@/lib/db"))["prisma"];
  let offices: typeof import("@/modules/offices");
  let schema: typeof import("@/lib/db/schema-check");

  let officeId = "";
  let hrUserId = "";

  const qrEnv = () => {
    process.env.QR_SIGNING_KEY_SECRET = qrSecret;
    process.env.QR_SIGNING_KEYS_JSON = "";
    process.env.QR_ACTIVE_KID = "k1";
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    qrEnv();
    process.env.QR_ISSUER = "trchr:office";
    process.env.QR_AUDIENCE = "trchr:attendance";
    process.env.JEV_MODE = "stub";

    prisma = (await import("@/lib/db")).prisma;
    offices = await import("@/modules/offices");
    schema = await import("@/lib/db/schema-check");

    officeId = (
      await prisma.office.create({
        data: {
          name: `Setup Office ${tag}`,
          timezone: TIME_ZONE,
          latitude: 14.5547,
          longitude: 121.0244,
          geofenceRadiusMeters: 60,
          maxAccuracyMeters: 25,
        },
      })
    ).id;
    hrUserId = (
      await prisma.user.create({
        data: { email: `hr-setup-${tag}@example.test`, name: "HR Setup", role: "HR", status: "ACTIVE", emailVerified: true },
      })
    ).id;
    await prisma.attendancePolicyVersion.create({
      data: {
        officeId,
        version: 1,
        status: "PUBLISHED",
        effectiveFromUtc: new Date("2025-01-01T00:00:00Z"),
        publishedAtUtc: new Date("2025-01-01T00:00:00Z"),
        // A window that ends at midnight is stored as 1440 minutes ("24:00").
        scheduleRules: { workdays: [1, 2, 3, 4, 5], windows: [{ startMinutes: 480, endMinutes: 1440 }] },
        breakRules: [],
        creditRules: { roundingMode: "NONE", roundingUnitMinutes: 1, dailyCapMinutes: 480 },
      },
    });
  });

  afterEach(() => qrEnv());

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditEvent.deleteMany({ where: { actorId: hrUserId } });
    await prisma.qrCheckpoint.deleteMany({ where: { officeId } });
    await prisma.attendancePolicyVersion.deleteMany({ where: { officeId } });
    await prisma.office.delete({ where: { id: officeId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: hrUserId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  const ids = () => ({ actorId: hrUserId, officeId, correlationId: randomUUID() });

  it("loads Office and QR and Policies for the office", async () => {
    const setup = await offices.getOfficeSetup(officeId);
    expect(setup.office.id).toBe(officeId);
    expect(setup.schemaBehind).toBe(false);
    expect(setup.activePolicy.version).toBe(1);
    expect(setup.activePolicy.rules.end).toBe("24:00");

    const policies = await offices.listPolicyVersions(undefined, officeId);
    expect(policies.versions.map((v) => v.state)).toEqual(["ACTIVE"]);
    expect(policies.timeZone).toBe(TIME_ZONE);
  });

  it("saves office settings and never writes coordinates to the audit log", async () => {
    const office = await prisma.office.findUniqueOrThrow({ where: { id: officeId } });
    const saved = await offices.updateOfficeSettings({
      ...ids(),
      expectedConfigVersion: office.configVersion,
      radiusM: 70,
      maxAccuracyM: 30,
      latitude: 14.5548,
      longitude: 121.0245,
      correlationId: randomUUID(),
    });
    expect(saved.settingsVersion).toBe(office.configVersion + 1);
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { resourceId: officeId, action: "office.settings_updated" },
      orderBy: { occurredAtUtc: "desc" },
    });
    expect(JSON.stringify(audit.afterValues)).not.toMatch(/14\.554|121\.024/);
    expect(audit.afterValues).toMatchObject({ pinMoved: true, geofenceRadiusMeters: 70 });
  });

  it("saves a draft from tomorrow, refuses today, and publishes it as a scheduled version", async () => {
    const draft = await offices.createPolicyDraft(ids());
    expect(draft.version).toBe(2);
    const tomorrow = addDays(officeToday(), 1);

    await expect(
      offices.savePolicyDraft({ ...ids(), version: 2, fromIso: officeToday(), rules: RULES }),
    ).rejects.toMatchObject({ code: "START_IN_PAST", status: 422 });

    // A stored "24:00" end and a bad time answer 400 with the field, never a server error.
    await expect(
      offices.savePolicyDraft({ ...ids(), version: 2, fromIso: tomorrow, rules: { ...RULES, start: "" } }),
    ).rejects.toMatchObject({ code: "INVALID_POLICY", status: 400, details: { field: "schedule" } });
    await expect(
      offices.savePolicyDraft({ ...ids(), version: 2, fromIso: tomorrow, rules: { ...RULES, end: "24:00" } }),
    ).resolves.toHaveProperty("savedAt");

    await offices.savePolicyDraft({ ...ids(), version: 2, fromIso: tomorrow, rules: RULES });
    await expect(offices.publishPolicyVersion({ ...ids(), version: 2 })).resolves.toMatchObject({ version: 2 });

    const policies = await offices.listPolicyVersions(2, officeId);
    expect(policies.versions.map((v) => [v.version, v.state])).toEqual([
      [2, "SCHEDULED"],
      [1, "ACTIVE"],
    ]);
    expect(policies.selected.fromIso).toBe(tomorrow);
    // The active version ends the day before the scheduled one starts.
    expect(policies.versions[1]!.toIso).toBe(officeToday());
    expect((await offices.getOfficeSetup(officeId)).activePolicy.version).toBe(1);
  });

  it("refuses to publish a draft whose start has passed", async () => {
    const draft = await offices.createPolicyDraft(ids());
    await prisma.attendancePolicyVersion.update({
      where: { officeId_version: { officeId, version: draft.version } },
      data: { effectiveFromUtc: new Date(Date.now() - 60 * 60 * 1000) },
    });
    await expect(offices.publishPolicyVersion({ ...ids(), version: draft.version })).rejects.toMatchObject({
      code: "START_IN_PAST",
    });
    await prisma.attendancePolicyVersion.delete({ where: { officeId_version: { officeId, version: draft.version } } });
  });

  it("adds, rotates, rotates all, prints and revokes checkpoints", async () => {
    const created = await offices.createCheckpoint({ ...ids(), name: `Door ${tag}`, action: "TIME_IN" });
    expect(created.codeVersion).toBe(1);

    const rotated = await offices.rotateCheckpointCredential({ ...ids(), checkpointId: created.id });
    expect(rotated.codeVersion).toBe(2);
    expect(rotated.qrToken).toMatch(/^trchr1\./);

    const all = await offices.rotateAllActiveCheckpoints(ids());
    expect(all.checkpoints.find((c) => c.id === created.id)?.codeVersion).toBe(3);

    const print = await offices.issueCheckpointToken(created.id);
    expect(print?.token).toMatch(/^trchr1\./);
    const printAll = await offices.issueAllActiveCheckpointTokens(officeId);
    expect(printAll.items.some((item) => item.checkpoint.id === created.id && item.token)).toBe(true);

    await expect(offices.revokeCheckpoint({ ...ids(), checkpointId: created.id })).resolves.toHaveProperty("revokedIso");
    await expect(offices.rotateCheckpointCredential({ ...ids(), checkpointId: created.id })).rejects.toMatchObject({
      code: "CHECKPOINT_REVOKED",
    });
  });

  it("answers QR_KEYS_NOT_SET when the signing keys are missing or invalid, and changes nothing", async () => {
    const created = await offices.createCheckpoint({ ...ids(), name: `Keys ${tag}`, action: "TIME_OUT" });
    const keys = { code: "QR_KEYS_NOT_SET", status: 503, message: "QR signing keys are not set up. Tell IT." };

    for (const broken of [
      { QR_SIGNING_KEY_SECRET: "", QR_SIGNING_KEYS_JSON: "" },
      { QR_SIGNING_KEY_SECRET: "", QR_SIGNING_KEYS_JSON: "{not json" },
      { QR_SIGNING_KEY_SECRET: "", QR_SIGNING_KEYS_JSON: JSON.stringify({ k1: "short" }) },
      { QR_SIGNING_KEY_SECRET: "", QR_SIGNING_KEYS_JSON: JSON.stringify({ other: qrSecret }) },
    ]) {
      Object.assign(process.env, broken);
      await expect(offices.rotateCheckpointCredential({ ...ids(), checkpointId: created.id })).rejects.toMatchObject(keys);
      await expect(offices.rotateAllActiveCheckpoints(ids())).rejects.toMatchObject(keys);
      await expect(offices.issueCheckpointToken(created.id)).rejects.toMatchObject(keys);
      await expect(offices.issueAllActiveCheckpointTokens(officeId)).rejects.toMatchObject(keys);
    }
    // Nothing was rotated, so the printed posters still work.
    const row = await prisma.qrCheckpoint.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.credentialVersion).toBe(1);
  });

  it("reports the applied migrations as up to date", async () => {
    await expect(schema.checkSchema(prisma)).resolves.toEqual({ ok: true });
  });

  describe("when the database is behind the code", () => {
    // Simulates deploying before migration 0003 (office.allowed_networks) was applied.
    beforeAll(async () => {
      await prisma.$executeRawUnsafe(`ALTER TABLE "office" DROP COLUMN "allowed_networks"`);
    });
    afterAll(async () => {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "office" ADD COLUMN IF NOT EXISTS "allowed_networks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`,
      );
    });

    it("still loads Office and QR, marked as behind, and Policies", async () => {
      const setup = await offices.getOfficeSetup(officeId);
      expect(setup.schemaBehind).toBe(true);
      expect(setup.office.allowedNetworks).toEqual([]);
      await expect(offices.listPolicyVersions(undefined, officeId)).resolves.toHaveProperty("versions");
    });

    it("still saves the radius, adds and rotates checkpoints, and drafts policies", async () => {
      const office = await prisma.office.findUniqueOrThrow({
        where: { id: officeId },
        select: { configVersion: true },
      });
      await expect(
        offices.updateOfficeSettings({ ...ids(), expectedConfigVersion: office.configVersion, radiusM: 65, maxAccuracyM: 30 }),
      ).resolves.toHaveProperty("settingsVersion");
      const created = await offices.createCheckpoint({ ...ids(), name: `Behind ${tag}`, action: "TIME_IN" });
      await expect(offices.rotateCheckpointCredential({ ...ids(), checkpointId: created.id })).resolves.toHaveProperty("qrToken");
      await expect(offices.issueCheckpointToken(created.id)).resolves.toHaveProperty("token");
      await expect(offices.createPolicyDraft(ids())).resolves.toHaveProperty("version");
    });

    it("answers SCHEMA_BEHIND when HR changes the Wi-Fi list", async () => {
      const office = await prisma.office.findUniqueOrThrow({ where: { id: officeId }, select: { configVersion: true } });
      await expect(
        offices.updateOfficeSettings({
          ...ids(),
          expectedConfigVersion: office.configVersion,
          radiusM: 65,
          maxAccuracyM: 30,
          allowedNetworks: ["203.0.113.7"],
        }),
      ).rejects.toMatchObject({ code: "SCHEMA_BEHIND", status: 503, message: "The database needs an update. Tell IT." });
    });

    it("reports the missing column in the readiness check", async () => {
      const result = await schema.checkSchema(prisma);
      expect(result.ok).toBe(false);
    });
  });
});
