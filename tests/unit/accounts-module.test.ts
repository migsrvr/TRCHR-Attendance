import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = {
  user: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
  office: { findFirst: vi.fn() },
  internship: { findFirst: vi.fn(), update: vi.fn() },
  account: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  session: { deleteMany: vi.fn() },
  verification: { deleteMany: vi.fn(), create: vi.fn() },
  $queryRaw: vi.fn(),
};
const prisma = {
  $transaction: vi.fn(async (work: (client: typeof tx) => unknown) => work(tx)),
  user: { findUnique: vi.fn() },
  office: { findFirst: vi.fn() },
  verification: { findFirst: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
};
const sendSetupLinkEmail = vi.fn();
const sendAccountChangedEmail = vi.fn();
const recordAuditEvent = vi.fn();

vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/mail", () => ({ sendSetupLinkEmail, sendAccountChangedEmail }));
vi.mock("@/modules/audit", () => ({ recordAuditEvent }));
vi.mock("better-auth/crypto", () => ({ hashPassword: async () => "hashed" }));

const {
  getSetupLinkByToken,
  inviteHrUser,
  redeemSetupToken,
  resendHrSetupLink,
  resendSetupLink,
  setUserDisabled,
  updateIntern,
} = await import("@/modules/accounts");
const { PRIVACY_NOTICE_VERSION } = await import("@/lib/privacy");

const intern = { id: "u1", role: "INTERN", status: "PENDING", name: "Rina Cruz", email: "rina@school.edu.ph" };
const audited = () => recordAuditEvent.mock.calls.map(([, event]) => event);

beforeEach(() => {
  vi.clearAllMocks();
  sendSetupLinkEmail.mockResolvedValue({ delivered: true });
  sendAccountChangedEmail.mockResolvedValue({ delivered: true });
  tx.session.deleteMany.mockResolvedValue({ count: 1 });
  tx.verification.deleteMany.mockResolvedValue({ count: 1 });
  tx.account.findFirst.mockResolvedValue(null);
  prisma.verification.create.mockResolvedValue({ id: "v-new" });
  prisma.verification.deleteMany.mockResolvedValue({ count: 1 });
});

/** Every verification.deleteMany filter, inside or outside a transaction. */
const linkDeletes = () =>
  [...tx.verification.deleteMany.mock.calls, ...prisma.verification.deleteMany.mock.calls].map(
    ([arg]) => (arg as { where: Record<string, unknown> }).where,
  );
/** Deletes that end the setup links the person already holds. */
const revokesOldLinks = () => linkDeletes().filter((where) => where.identifier === "setup:u1");

describe("setting a password", () => {
  const redeem = (privacyNoticeVersion?: string) =>
    redeemSetupToken({ token: "token-token", newPassword: "long-enough-pass", correlationId: "c", privacyNoticeVersion });

  beforeEach(() => {
    prisma.verification.findFirst.mockResolvedValue({ id: "v1", identifier: "setup:u1" });
    prisma.user.findUnique.mockResolvedValue(intern);
  });

  it("refuses an intern who has not accepted the privacy notice, without using up the link", async () => {
    await expect(redeem()).rejects.toMatchObject({ status: 422, code: "PRIVACY_NOT_ACKNOWLEDGED" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("records the accepted version and signs out older sessions", async () => {
    await redeem(PRIVACY_NOTICE_VERSION);
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(audited()[0]?.afterValues).toMatchObject({ privacyNoticeVersion: PRIVACY_NOTICE_VERSION });
  });

  it("does not ask HR for the intern notice", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...intern, role: "HR" });
    await expect(redeem()).resolves.toMatchObject({ role: "HR" });
  });

  it("records a first password as account setup", async () => {
    await redeem(PRIVACY_NOTICE_VERSION);
    expect(audited()[0]).toMatchObject({
      action: "account.activated",
      afterValues: expect.objectContaining({ summary: "Rina Cruz completed password setup" }),
    });
  });

  it("records a password set from a reset link as a password change, not setup", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...intern, status: "ACTIVE" });
    await redeem(PRIVACY_NOTICE_VERSION);
    expect(audited()[0]).toMatchObject({
      action: "account.password_changed",
      beforeValues: { status: "ACTIVE" },
      afterValues: expect.objectContaining({ summary: "Rina Cruz set a new password from a reset link" }),
    });
  });

  it("ends any other link the person still holds once the password is set", async () => {
    await redeem(PRIVACY_NOTICE_VERSION);
    expect(tx.verification.deleteMany).toHaveBeenCalledWith({ where: { id: "v1" } });
    expect(revokesOldLinks()).toEqual([{ identifier: "setup:u1" }]);
  });
});

describe("opening a password link", () => {
  const open = () => getSetupLinkByToken("a-long-enough-raw-token");

  beforeEach(() => {
    prisma.verification.findFirst.mockResolvedValue({
      id: "v1",
      identifier: "setup:u1",
      expiresAt: new Date("2026-10-25T10:00:00Z"),
    });
  });

  it("marks a first-time link for a pending account as setup", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...intern, internships: [] });
    await expect(open()).resolves.toMatchObject({ purpose: "setup", firstName: "Rina" });
  });

  it("marks a link for an account that is already active as a reset", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...intern, status: "ACTIVE", internships: [] });
    await expect(open()).resolves.toMatchObject({ purpose: "reset" });
  });
});

describe("email delivery", () => {
  it("says so when an invite email could not be sent", async () => {
    sendSetupLinkEmail.mockRejectedValue(new Error("smtp down"));
    tx.user.findUnique.mockResolvedValue(null);
    tx.user.create.mockResolvedValue({ id: "h1", name: "Mara Lim", email: "mara@example.com" });
    await expect(
      inviteHrUser({ actorId: "a", actorRole: "HR", name: "Mara Lim", email: "mara@example.com", correlationId: "c" }),
    ).resolves.toMatchObject({ emailSent: false });
  });

  it("fails a resend the mail server refused", async () => {
    sendSetupLinkEmail.mockRejectedValue(new Error("smtp down"));
    prisma.user.findUnique.mockResolvedValue({ ...intern, internships: [] });
    await expect(resendSetupLink({ actorId: "a", internUserId: "u1", correlationId: "c" })).rejects.toMatchObject({
      status: 502,
      code: "MAIL_DELIVERY_FAILED",
    });
  });

  it("records a resend for an active account as a password reset", async () => {
    prisma.user.findUnique.mockResolvedValue({ ...intern, status: "ACTIVE", internships: [] });
    await resendSetupLink({ actorId: "a", internUserId: "u1", correlationId: "c" });
    expect(audited()[0]?.action).toBe("account.password_reset");
    expect(sendSetupLinkEmail).toHaveBeenCalledWith(expect.objectContaining({ purpose: "reset" }));
  });
});

describe("a new link replaces the old one only after it is sent", () => {
  const hrUser = { ...intern, role: "HR", status: "ACTIVE", name: "Mara Lim", email: "mara@example.com" };
  const cases = [
    {
      name: "intern",
      arrange: () => prisma.user.findUnique.mockResolvedValue({ ...intern, status: "ACTIVE", internships: [] }),
      resend: () => resendSetupLink({ actorId: "a", internUserId: "u1", correlationId: "c" }),
    },
    {
      name: "HR user",
      arrange: () => {
        prisma.user.findUnique.mockResolvedValue(hrUser);
        tx.user.findUnique.mockResolvedValue(hrUser);
        prisma.office.findFirst.mockResolvedValue({ timezone: "Asia/Manila" });
        tx.office.findFirst.mockResolvedValue({ timezone: "Asia/Manila" });
      },
      resend: () => resendHrSetupLink({ actorId: "a", actorRole: "HR", targetUserId: "u1", correlationId: "c" }),
    },
  ];

  for (const { name, arrange, resend } of cases) {
    describe(`for an ${name}`, () => {
      beforeEach(arrange);

      it("keeps the previous link working when the email fails, and drops the unsent one", async () => {
        sendSetupLinkEmail.mockRejectedValue(new Error("smtp down"));
        await expect(resend()).rejects.toMatchObject({ status: 502, code: "MAIL_DELIVERY_FAILED" });
        expect(revokesOldLinks()).toEqual([]);
        expect(linkDeletes()).toContainEqual({ id: "v-new" });
        // Nothing records a link that never went out.
        expect(audited()).toEqual([]);
        expect(tx.user.update).not.toHaveBeenCalled();
      });

      it("ends the older links only after the new one is sent", async () => {
        await resend();
        expect(revokesOldLinks()).toEqual([{ identifier: "setup:u1", id: { not: "v-new" } }]);
        const sentAt = sendSetupLinkEmail.mock.invocationCallOrder[0]!;
        const revokedAt = tx.verification.deleteMany.mock.invocationCallOrder[0]!;
        expect(revokedAt).toBeGreaterThan(sentAt);
        expect(audited()[0]?.action).toBe("account.password_reset");
        expect(tx.user.update).toHaveBeenCalledWith(
          expect.objectContaining({ data: { setupLinkSentAtUtc: expect.any(Date) } }),
        );
      });
    });
  }
});

describe("re-enabling an account", () => {
  const enable = () => setUserDisabled({ actorId: "a", targetUserId: "u1", disabled: false, correlationId: "c" });

  beforeEach(() => prisma.user.findUnique.mockResolvedValue({ ...intern, status: "DISABLED" }));

  it("returns a never-activated account to pending", async () => {
    await expect(enable()).resolves.toEqual({ status: "PENDING" });
  });

  it("returns an account with a password to active", async () => {
    tx.account.findFirst.mockResolvedValue({ id: "acc", password: "hashed" });
    await expect(enable()).resolves.toEqual({ status: "ACTIVE" });
  });
});

describe("correcting an intern's name or email", () => {
  const update = (changes: { name?: string; email?: string }) =>
    updateIntern({ actorId: "a", targetUserId: "u1", correlationId: "c", ...changes });

  beforeEach(() => {
    tx.internship.findFirst.mockResolvedValue({
      id: "n1",
      departmentId: "d1",
      attendanceVersion: 1,
      startDate: new Date("2026-10-01T00:00:00Z"),
      endDate: null,
      intern: { name: intern.name, email: intern.email, status: "ACTIVE" },
      department: { name: "Sales" },
      office: { timezone: "Asia/Manila" },
    });
    tx.internship.update.mockResolvedValue({ id: "n1", attendanceVersion: 2, departmentId: "d1" });
    tx.user.findUnique.mockResolvedValue(null);
  });

  it("refuses an email another account uses", async () => {
    tx.user.findUnique.mockResolvedValue({ id: "someone-else" });
    await expect(update({ email: "taken@example.com" })).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("signs out, cancels setup links and tells both addresses about an email change", async () => {
    await update({ email: " Rina.Cruz@School.edu.ph " });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { email: "rina.cruz@school.edu.ph" },
    });
    expect(tx.session.deleteMany).toHaveBeenCalled();
    expect(tx.verification.deleteMany).toHaveBeenCalledWith({ where: { identifier: "setup:u1" } });
    expect(sendAccountChangedEmail.mock.calls.map(([mail]) => mail.to)).toEqual([
      "rina.cruz@school.edu.ph",
      intern.email,
    ]);
    expect(audited().map((event) => event.action)).toContain("account.intern_identity_updated");
  });

  it("keeps sessions for a name-only change", async () => {
    await update({ name: "Rina D. Cruz" });
    expect(tx.session.deleteMany).not.toHaveBeenCalled();
    expect(sendAccountChangedEmail).toHaveBeenCalledTimes(1);
  });
});
