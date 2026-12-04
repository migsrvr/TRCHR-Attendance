/**
 * PostgreSQL checks for invite emails: a setup link counts as sent only once
 * the email went out, and a failed email leaves the person's older link alone.
 *
 * Runs only when TEST_DATABASE_URL points to a throwaway, migrated database.
 */

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim();

const mail = vi.hoisted(() => ({ fail: false }));

vi.mock("@/lib/mail", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/mail")>();
  return {
    ...real,
    sendSetupLinkEmail: async () => {
      if (mail.fail) throw new Error("injected SMTP failure");
      return { delivered: true };
    },
  };
});

describe.skipIf(!TEST_DB_URL)("PostgreSQL invite emails", () => {
  const tag = randomUUID().slice(0, 8);
  let prisma: (typeof import("@/lib/db"))["prisma"];
  let accounts: typeof import("@/modules/accounts");
  const ids = { office: "", department: "", hr: "" };

  const links = (userId: string) => prisma.verification.findMany({ where: { identifier: `setup:${userId}` } });
  const sentAt = async (userId: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).setupLinkSentAtUtc;

  const addIntern = (email: string) =>
    accounts.provisionIntern({
      actorId: ids.hr,
      clientRequestId: randomUUID(),
      email,
      name: "Invite Check",
      departmentId: ids.department,
      officeId: ids.office,
      requiredMinutes: 24_000,
      startDate: "2026-01-05",
      correlationId: randomUUID(),
    });

  const inviteHr = (email: string) =>
    accounts.inviteHrUser({ actorId: ids.hr, actorRole: "HR", name: "Invite Check HR", email, correlationId: randomUUID() });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.BETTER_AUTH_SECRET = "integration-auth-secret-at-least-32-chars";
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    process.env.APP_ORIGIN = "http://localhost:3000";

    ({ prisma } = await import("@/lib/db"));
    accounts = await import("@/modules/accounts");

    ids.office = (
      await prisma.office.create({
        data: {
          name: `Invite Office ${tag}`,
          timezone: "Asia/Manila",
          latitude: 14.5547,
          longitude: 121.0244,
          geofenceRadiusMeters: 75,
          maxAccuracyMeters: 35,
          configVersion: 1,
        },
      })
    ).id;
    ids.department = (await prisma.department.create({ data: { name: `Invite Dept ${tag}`, active: true } })).id;
    ids.hr = (
      await prisma.user.create({
        data: { email: `hr-invite-${tag}@example.test`, name: "Invite HR", role: "HR", status: "ACTIVE", emailVerified: true },
      })
    ).id;
  });

  beforeEach(() => {
    mail.fail = false;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("does not mark a new intern's link as sent when the email fails", async () => {
    mail.fail = true;
    const result = await addIntern(`intern-fail-${tag}@example.test`);
    expect(result.emailSent).toBe(false);
    expect(await sentAt(result.userId)).toBeNull();
    // Nobody received the link, so none is left usable.
    expect(await links(result.userId)).toHaveLength(0);
  });

  it("marks a new intern's link as sent once the email goes out", async () => {
    const result = await addIntern(`intern-ok-${tag}@example.test`);
    expect(result.emailSent).toBe(true);
    expect(await sentAt(result.userId)).toBeInstanceOf(Date);
    expect(await links(result.userId)).toHaveLength(1);
  });

  it("keeps a pending intern's working link when re-adding them and the email fails", async () => {
    const email = `intern-readd-${tag}@example.test`;
    const first = await addIntern(email);
    const [oldLink] = await links(first.userId);
    const firstSentAt = await sentAt(first.userId);
    await prisma.internship.update({ where: { id: first.internshipId }, data: { status: "CANCELLED" } });

    mail.fail = true;
    const again = await addIntern(email);
    expect(again.userId).toBe(first.userId);
    expect(again.emailSent).toBe(false);
    expect((await links(first.userId)).map((link) => link.id)).toEqual([oldLink!.id]);
    expect(await sentAt(first.userId)).toEqual(firstSentAt);
  });

  it("replaces a pending intern's link when re-adding them and the email goes out", async () => {
    const email = `intern-readd-ok-${tag}@example.test`;
    const first = await addIntern(email);
    const [oldLink] = await links(first.userId);
    await prisma.internship.update({ where: { id: first.internshipId }, data: { status: "CANCELLED" } });

    const again = await addIntern(email);
    expect(again.emailSent).toBe(true);
    const now = await links(first.userId);
    expect(now).toHaveLength(1);
    expect(now[0]!.id).not.toBe(oldLink!.id);
  });

  it("does not mark an HR invite as sent when the email fails", async () => {
    mail.fail = true;
    const result = await inviteHr(`hr-fail-${tag}@example.test`);
    expect(result.emailSent).toBe(false);
    expect(result.setupLinkSentIso).toBeUndefined();
    expect(await sentAt(result.id)).toBeNull();
    expect(await links(result.id)).toHaveLength(0);
  });

  it("marks an HR invite as sent once the email goes out", async () => {
    const result = await inviteHr(`hr-ok-${tag}@example.test`);
    expect(result.emailSent).toBe(true);
    expect(result.setupLinkSentIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await sentAt(result.id)).toBeInstanceOf(Date);
    expect(await links(result.id)).toHaveLength(1);
  });
});
