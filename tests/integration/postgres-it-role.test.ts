/**
 * PostgreSQL checks for the IT role: HR may invite only the first IT account,
 * only IT manages IT accounts, IT manages HR accounts, and neither role can
 * lose its last active account.
 *
 * Runs only when TEST_DATABASE_URL points to a throwaway, migrated database.
 */

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const TEST_DB_URL = process.env.TEST_DATABASE_URL?.trim();

vi.mock("@/lib/mail", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/mail")>();
  return { ...real, sendSetupLinkEmail: async () => ({ delivered: true }) };
});

describe.skipIf(!TEST_DB_URL)("PostgreSQL IT role", () => {
  const tag = randomUUID().slice(0, 8);
  let prisma: (typeof import("@/lib/db"))["prisma"];
  let accounts: typeof import("@/modules/accounts");
  const ids = { hr: "", hr2: "" };

  const email = (label: string) => `${label}-${tag}-${randomUUID().slice(0, 4)}@example.test`;
  const invite = (actorId: string, actorRole: "HR" | "IT", role: "HR" | "IT") =>
    accounts.inviteHrUser({ actorId, actorRole, role, name: `${role} Person`, email: email(role.toLowerCase()), correlationId: randomUUID() });
  const activate = (id: string) => prisma.user.update({ where: { id }, data: { status: "ACTIVE" } });
  const setStatus = (actorId: string, actorRole: "HR" | "IT", targetUserId: string, status: "ACTIVE" | "DISABLED") =>
    accounts.setHrUserStatus({ actorId, actorRole, targetUserId, status, correlationId: randomUUID() });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.BETTER_AUTH_SECRET = "integration-auth-secret-at-least-32-chars";
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    process.env.APP_ORIGIN = "http://localhost:3000";

    ({ prisma } = await import("@/lib/db"));
    accounts = await import("@/modules/accounts");

    // Start from no IT accounts, as on the day the role is introduced.
    await prisma.user.updateMany({ where: { role: "IT" }, data: { status: "DISABLED" } });
    for (const key of ["hr", "hr2"] as const) {
      ids[key] = (
        await prisma.user.create({
          data: { email: email(key), name: `IT Role ${key}`, role: "HR", status: "ACTIVE", emailVerified: true },
        })
      ).id;
    }
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("lets HR invite the first IT account, then only IT invites IT", async () => {
    expect((await accounts.listHrUsers({ userId: ids.hr, role: "HR" })).canInviteIt).toBe(true);
    const first = await invite(ids.hr, "HR", "IT");
    expect(await prisma.user.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ role: "IT", status: "PENDING" });
    await activate(first.id);

    expect((await accounts.listHrUsers({ userId: ids.hr, role: "HR" })).canInviteIt).toBe(false);
    await expect(invite(ids.hr, "HR", "IT")).rejects.toMatchObject({ code: "FORBIDDEN" });

    const second = await invite(first.id, "IT", "IT");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: second.id } })).role).toBe("IT");
    // IT can invite HR too.
    const hr = await invite(first.id, "IT", "HR");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: hr.id } })).role).toBe("HR");
  });

  it("stops HR from changing IT accounts, and lets IT manage HR", async () => {
    const it1 = await invite(ids.hr, "HR", "IT").catch(async () => {
      const existing = await prisma.user.findFirstOrThrow({ where: { role: "IT", status: { not: "DISABLED" } } });
      return { id: existing.id };
    });
    await activate(it1.id);

    await expect(setStatus(ids.hr, "HR", it1.id, "DISABLED")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      accounts.revokeHrSessions({ actorId: ids.hr, actorRole: "HR", targetUserId: it1.id, correlationId: randomUUID() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      accounts.resendHrSetupLink({ actorId: ids.hr, actorRole: "HR", targetUserId: it1.id, correlationId: randomUUID() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(setStatus(it1.id, "IT", ids.hr2, "DISABLED")).resolves.toEqual({ status: "DISABLED" });
    // Back on; still pending, because this test account never set a password.
    await expect(setStatus(it1.id, "IT", ids.hr2, "ACTIVE")).resolves.toEqual({ status: "PENDING" });

    const team = await accounts.listHrUsers({ userId: ids.hr, role: "HR" });
    expect(team.users.find((user) => user.id === it1.id)).toMatchObject({ role: "IT", canManage: false });
    expect(team.users.find((user) => user.id === ids.hr2)).toMatchObject({ role: "HR", canManage: true });
  });

  it("keeps at least one active IT account", async () => {
    const active = await prisma.user.findMany({ where: { role: "IT", status: "ACTIVE" } });
    const [keep, ...others] = active;
    // Leave exactly one active IT account, then try to switch it off.
    for (const other of others) await setStatus(keep!.id, "IT", other.id, "DISABLED");
    const helper = await invite(keep!.id, "IT", "IT");
    await activate(helper.id);
    await setStatus(keep!.id, "IT", helper.id, "DISABLED");
    await expect(setStatus(helper.id, "IT", keep!.id, "DISABLED")).rejects.toMatchObject({ code: "LAST_ACTIVE_IT" });
  });

  it("serializes simultaneous mutual disables so the last active IT or HR account survives", async () => {
    // Prepare exactly two active IT accounts and race them disabling each other.
    const activeIt = await prisma.user.findMany({ where: { role: "IT", status: "ACTIVE" } });
    const itA = activeIt[0]!;
    for (const extra of activeIt.slice(1)) await setStatus(itA.id, "IT", extra.id, "DISABLED");
    const itB = await invite(itA.id, "IT", "IT");
    await activate(itB.id);

    const itOutcomes = await Promise.allSettled([
      setStatus(itA.id, "IT", itB.id, "DISABLED"),
      setStatus(itB.id, "IT", itA.id, "DISABLED"),
    ]);
    expect(itOutcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const itRejected = itOutcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");
    expect(itRejected).toHaveLength(1);
    expect(itRejected[0]!.reason).toMatchObject({ code: "LAST_ACTIVE_IT" });
    expect(await prisma.user.count({ where: { role: "IT", status: "ACTIVE" } })).toBe(1);

    // Prepare exactly two active HR accounts and race them disabling each other.
    await prisma.user.updateMany({
      where: { role: "HR", id: { notIn: [ids.hr, ids.hr2] } },
      data: { status: "DISABLED" },
    });
    await prisma.user.updateMany({
      where: { id: { in: [ids.hr, ids.hr2] } },
      data: { status: "ACTIVE" },
    });

    const hrOutcomes = await Promise.allSettled([
      setStatus(ids.hr, "HR", ids.hr2, "DISABLED"),
      setStatus(ids.hr2, "HR", ids.hr, "DISABLED"),
    ]);
    expect(hrOutcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const hrRejected = hrOutcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");
    expect(hrRejected).toHaveLength(1);
    expect(hrRejected[0]!.reason).toMatchObject({ code: "LAST_ACTIVE_HR" });
    expect(await prisma.user.count({ where: { role: "HR", status: "ACTIVE" } })).toBe(1);
  });

  it("serializes simultaneous HR invites for the first IT account so only one succeeds", async () => {
    await prisma.user.updateMany({ where: { role: "IT" }, data: { status: "DISABLED" } });
    await prisma.user.updateMany({ where: { id: { in: [ids.hr, ids.hr2] } }, data: { status: "ACTIVE" } });

    const inviteOutcomes = await Promise.allSettled([
      invite(ids.hr, "HR", "IT"),
      invite(ids.hr2, "HR", "IT"),
    ]);

    expect(inviteOutcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const rejected = inviteOutcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: "FORBIDDEN" });
    expect(await prisma.user.count({ where: { role: "IT", status: { not: "DISABLED" } } })).toBe(1);
  });
});
