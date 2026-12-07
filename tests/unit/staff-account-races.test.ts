import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

interface FakeUser {
  id: string;
  name: string;
  email: string;
  role: "HR" | "IT" | "INTERN";
  status: "ACTIVE" | "PENDING" | "DISABLED";
  emailVerified: boolean;
  setupLinkSentAtUtc?: Date | null;
  lastSignInAtUtc?: Date | null;
}

const state = {
  users: [] as FakeUser[],
  locks: new Map<string, Promise<void>>(),
};

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

function matchUser(user: FakeUser, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  if (typeof where.id === "string" && user.id !== where.id) return false;
  if (typeof where.id === "object" && where.id !== null) {
    const idCond = where.id as { not?: string };
    if (idCond.not && user.id === idCond.not) return false;
  }
  if (typeof where.email === "string" && user.email !== where.email) return false;
  if (typeof where.role === "string" && user.role !== where.role) return false;
  if (typeof where.status === "string" && user.status !== where.status) return false;
  if (typeof where.status === "object" && where.status !== null) {
    const stCond = where.status as { not?: string };
    if (stCond.not && user.status === stCond.not) return false;
  }
  return true;
}

function makeDbMethods(onAcquireLock?: (key: string) => Promise<void>) {
  return {
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("pg_advisory_xact_lock") && onAcquireLock) {
        const key = String(values[0] ?? sql);
        await onAcquireLock(key);
      }
      await tick();
      return 0;
    },
    office: {
      findFirst: async () => {
        await tick();
        return { timezone: "Asia/Manila" };
      },
    },
    user: {
      findUnique: async ({ where }: { where: Record<string, unknown> }) => {
        await tick();
        const found = state.users.find((u) => matchUser(u, where));
        return found ? { ...found } : null;
      },
      count: async ({ where }: { where?: Record<string, unknown> } = {}) => {
        await tick();
        return state.users.filter((u) => matchUser(u, where)).length;
      },
      create: async ({ data }: { data: Partial<FakeUser> }) => {
        await tick();
        const created: FakeUser = {
          id: randomUUID(),
          name: data.name ?? "Staff",
          email: data.email ?? "",
          role: (data.role as FakeUser["role"]) ?? "HR",
          status: (data.status as FakeUser["status"]) ?? "PENDING",
          emailVerified: Boolean(data.emailVerified),
          setupLinkSentAtUtc: null,
          lastSignInAtUtc: null,
        };
        state.users.push(created);
        return { ...created };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeUser> }) => {
        await tick();
        const target = state.users.find((u) => u.id === where.id);
        if (!target) throw new Error("User not found");
        Object.assign(target, data);
        return { ...target };
      },
    },
    session: {
      deleteMany: async () => {
        await tick();
        return { count: 0 };
      },
    },
    verification: {
      create: async () => {
        await tick();
        return { id: randomUUID() };
      },
      deleteMany: async () => {
        await tick();
        return { count: 0 };
      },
    },
    account: {
      findFirst: async () => {
        await tick();
        return { password: "hashed-password" };
      },
    },
    auditEvent: {
      create: async () => {
        await tick();
        return { id: randomUUID() };
      },
    },
  };
}

vi.mock("@/lib/mail", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/mail")>();
  return { ...real, sendSetupLinkEmail: async () => ({ delivered: true, transport: "console" as const }) };
});

vi.mock("@/lib/db", () => {
  const rootMethods = makeDbMethods();
  return {
    prisma: {
      ...rootMethods,
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
        const releaseFns: (() => void)[] = [];
        const heldKeys = new Set<string>();

        const acquireLock = async (key: string) => {
          if (heldKeys.has(key)) return;
          while (state.locks.has(key)) {
            await state.locks.get(key);
          }
          heldKeys.add(key);
          let release!: () => void;
          const gate = new Promise<void>((resolve) => {
            release = () => {
              state.locks.delete(key);
              resolve();
            };
          });
          state.locks.set(key, gate);
          releaseFns.push(release);
        };

        try {
          const tx = makeDbMethods(acquireLock);
          return await fn(tx);
        } finally {
          for (const release of releaseFns) release();
        }
      },
    },
  };
});

import { inviteHrUser, setHrUserStatus } from "@/modules/accounts";

describe("staff account concurrency races", () => {
  beforeEach(() => {
    state.users = [];
    state.locks.clear();
  });

  it("prevents two concurrent HR disables from turning off the last active HR account", async () => {
    state.users.push(
      { id: "hr-1", name: "HR One", email: "hr1@example.test", role: "HR", status: "ACTIVE", emailVerified: true },
      { id: "hr-2", name: "HR Two", email: "hr2@example.test", role: "HR", status: "ACTIVE", emailVerified: true },
    );

    const outcomes = await Promise.allSettled([
      setHrUserStatus({
        actorId: "hr-1",
        actorRole: "HR",
        targetUserId: "hr-2",
        status: "DISABLED",
        correlationId: "corr-1",
      }),
      setHrUserStatus({
        actorId: "hr-2",
        actorRole: "HR",
        targetUserId: "hr-1",
        status: "DISABLED",
        correlationId: "corr-2",
      }),
    ]);

    const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
    const rejected = outcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: "LAST_ACTIVE_HR" });
    expect(state.users.filter((u) => u.role === "HR" && u.status === "ACTIVE")).toHaveLength(1);
  });

  it("prevents two concurrent IT disables from turning off the last active IT account", async () => {
    state.users.push(
      { id: "it-1", name: "IT One", email: "it1@example.test", role: "IT", status: "ACTIVE", emailVerified: true },
      { id: "it-2", name: "IT Two", email: "it2@example.test", role: "IT", status: "ACTIVE", emailVerified: true },
    );

    const outcomes = await Promise.allSettled([
      setHrUserStatus({
        actorId: "it-1",
        actorRole: "IT",
        targetUserId: "it-2",
        status: "DISABLED",
        correlationId: "corr-3",
      }),
      setHrUserStatus({
        actorId: "it-2",
        actorRole: "IT",
        targetUserId: "it-1",
        status: "DISABLED",
        correlationId: "corr-4",
      }),
    ]);

    const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
    const rejected = outcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: "LAST_ACTIVE_IT" });
    expect(state.users.filter((u) => u.role === "IT" && u.status === "ACTIVE")).toHaveLength(1);
  });

  it("prevents two concurrent HR invites from creating two initial IT accounts", async () => {
    state.users.push(
      { id: "hr-1", name: "HR One", email: "hr1@example.test", role: "HR", status: "ACTIVE", emailVerified: true },
      { id: "hr-2", name: "HR Two", email: "hr2@example.test", role: "HR", status: "ACTIVE", emailVerified: true },
    );

    const outcomes = await Promise.allSettled([
      inviteHrUser({
        actorId: "hr-1",
        actorRole: "HR",
        role: "IT",
        name: "First IT A",
        email: "it-a@example.test",
        correlationId: "corr-5",
      }),
      inviteHrUser({
        actorId: "hr-2",
        actorRole: "HR",
        role: "IT",
        name: "First IT B",
        email: "it-b@example.test",
        correlationId: "corr-6",
      }),
    ]);

    const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
    const rejected = outcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ code: "FORBIDDEN" });
    expect(state.users.filter((u) => u.role === "IT" && u.status !== "DISABLED")).toHaveLength(1);
  });
});
