import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = {
  user: { findUnique: vi.fn() },
  internship: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn() },
  qrCheckpoint: { findUnique: vi.fn() },
  attendancePolicyVersion: { findFirst: vi.fn() },
  attendanceSession: { findFirst: vi.fn() },
  scanIntent: { create: vi.fn() },
  $queryRaw: vi.fn(),
};
const transaction = vi.fn(async (work: (client: typeof tx) => unknown) => work(tx));

vi.mock("@/lib/db", () => ({ prisma: { $transaction: transaction } }));
vi.mock("@/lib/qr/signer", () => ({ loadQrKeyringConfig: () => ({ issuer: "i", audience: "a", keyring: {} }) }));
const verifyQrCredential = vi.fn();
vi.mock("@/lib/qr/verifier", () => ({ verifyQrCredential, QrVerificationError: class extends Error {} }));

const { createScanIntent } = await import("@/modules/attendance");

const NOW = new Date("2026-10-19T01:00:00Z"); // 09:00 on 2026-10-19 in Manila

function arrange(options: {
  action?: "TIME_IN" | "TIME_OUT";
  startDate?: string;
  endDate?: string | null;
  openSessionDate?: string;
}) {
  const action = options.action ?? "TIME_IN";
  verifyQrCredential.mockResolvedValue({
    checkpointId: "cp",
    credentialVersion: 1,
    action,
    expiresAtUtc: new Date("2026-12-01T00:00:00Z"),
  });
  tx.$queryRaw.mockResolvedValue([{ now: NOW }]);
  tx.user.findUnique.mockResolvedValue({ id: "u", role: "INTERN", status: "ACTIVE" });
  tx.internship.findFirst.mockResolvedValue({ id: "n" });
  tx.internship.findUniqueOrThrow.mockResolvedValue({
    id: "n",
    officeId: "o",
    attendanceVersion: 1,
    startDate: new Date(`${options.startDate ?? "2026-10-01"}T00:00:00Z`),
    endDate: options.endDate ? new Date(`${options.endDate}T00:00:00Z`) : null,
    office: { timezone: "Asia/Manila" },
  });
  tx.qrCheckpoint.findUnique.mockResolvedValue({
    id: "cp",
    officeId: "o",
    name: "Main entrance",
    action,
    active: true,
    credentialVersion: 1,
    credentialExpiresAtUtc: null,
  });
  tx.attendancePolicyVersion.findFirst.mockResolvedValue({ id: "p" });
  tx.attendanceSession.findFirst.mockResolvedValue(
    options.openSessionDate
      ? { id: "s", version: 1, attendanceDate: new Date(`${options.openSessionDate}T00:00:00Z`) }
      : null,
  );
  tx.scanIntent.create.mockImplementation(async ({ data }) => ({ id: "intent", ...data }));
}

const request = { actorId: "u", qrToken: "token", correlationId: "c" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("scan intent rules", () => {
  it("sends the server clock and gives three minutes to finish", async () => {
    arrange({});
    const result = await createScanIntent(request);
    expect(result.serverNowUtc).toBe(NOW.toISOString());
    expect(result.expiresAtUtc).toBe("2026-10-19T01:03:00.000Z");
  });

  it("refuses Time in before the internship starts", async () => {
    arrange({ startDate: "2026-10-20" });
    await expect(createScanIntent(request)).rejects.toMatchObject({ code: "INTERNSHIP_NOT_STARTED" });
  });

  it("refuses Time in after the internship ends", async () => {
    arrange({ endDate: "2026-10-18" });
    await expect(createScanIntent(request)).rejects.toMatchObject({ code: "INTERNSHIP_ENDED" });
  });

  it("still allows Time out after the end date", async () => {
    arrange({ action: "TIME_OUT", endDate: "2026-10-18", openSessionDate: "2026-10-18" });
    await expect(createScanIntent(request)).resolves.toMatchObject({ action: "TIME_OUT" });
  });

  it("explains a Time out forgotten on an earlier day", async () => {
    arrange({ openSessionDate: "2026-10-16" });
    await expect(createScanIntent(request)).rejects.toMatchObject({
      code: "PREVIOUS_SESSION_OPEN",
      details: { openDate: "2026-10-16" },
    });
  });

  it("keeps the same-day message for a double Time in", async () => {
    arrange({ openSessionDate: "2026-10-19" });
    await expect(createScanIntent(request)).rejects.toMatchObject({ code: "ALREADY_TIMED_IN" });
  });
});
