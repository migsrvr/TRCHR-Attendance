import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tx = {
  office: { findFirst: vi.fn(), findUnique: vi.fn() },
  attendancePolicyVersion: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
};
const prisma = {
  $transaction: vi.fn(async (work: (client: typeof tx) => unknown) => work(tx)),
  qrCheckpoint: { findUnique: vi.fn(), findMany: vi.fn() },
  office: { findFirst: vi.fn() },
};
const signQrCredential = vi.fn(async () => "signed-token");

vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/modules/audit", () => ({ recordAuditEvent: vi.fn() }));
vi.mock("@/lib/qr/signer", () => ({
  loadQrKeyringConfig: () => ({ issuer: "i", audience: "a", activeKid: "k", keyring: { k: new Uint8Array(32) } }),
  signQrCredential,
}));

const { createPolicyDraft, issueAllActiveCheckpointTokens, issueCheckpointToken } = await import("@/modules/offices");

const office = { id: "o", name: "Main", timezone: "Asia/Manila" };
const checkpoint = (expires: string) => ({
  id: expires,
  name: "Entrance",
  action: "TIME_IN",
  active: true,
  credentialVersion: 1,
  credentialExpiresAtUtc: new Date(expires),
  revokedAtUtc: null,
  office,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-09T02:00:00Z"));
});

afterEach(() => vi.useRealTimers());

describe("printing posters", () => {
  it("gives no code for an expired checkpoint", async () => {
    prisma.qrCheckpoint.findUnique.mockResolvedValue(checkpoint("2026-10-08T00:00:00Z"));
    await expect(issueCheckpointToken("x")).resolves.toMatchObject({ token: null });
    expect(signQrCredential).not.toHaveBeenCalled();
  });

  it("marks only the expired posters in the bulk print", async () => {
    prisma.office.findFirst.mockResolvedValue(office);
    prisma.qrCheckpoint.findMany.mockResolvedValue([
      checkpoint("2026-10-08T00:00:00Z"),
      checkpoint("2026-11-08T00:00:00Z"),
    ]);
    const { items } = await issueAllActiveCheckpointTokens();
    expect(items.map((item) => item.token)).toEqual([null, "signed-token"]);
  });
});

describe("new policy versions", () => {
  it("start at midnight office time, not 08:00", async () => {
    tx.office.findFirst.mockResolvedValue(office);
    tx.attendancePolicyVersion.findFirst.mockResolvedValue(null);
    tx.attendancePolicyVersion.create.mockImplementation(async ({ data }) => ({ id: "p", ...data }));
    await createPolicyDraft({ actorId: "a", correlationId: "c" });
    expect(tx.attendancePolicyVersion.create.mock.calls[0]?.[0].data.effectiveFromUtc.toISOString()).toBe(
      "2026-10-09T16:00:00.000Z",
    );
  });
});
