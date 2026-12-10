/**
 * Accounts & Departments module (Technical Design v1.0 sections 2 and 10).
 *
 * Owns HR-driven intern provisioning (idempotent via provisionKey), single-use
 * setup token issuance/redemption (PENDING -> ACTIVE), session revocation,
 * account disable/enable, intern profile & department transfer updates, and
 * department lifecycle management.
 */

import { createHash, randomBytes } from "node:crypto";

import type { CorrectionReasonCategory, InternshipStatus, Prisma, UserRole, UserStatus } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";

import { can, canManageStaff } from "@/lib/auth/permissions";
import type { AuthenticatedActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getCachedDepartments, getCachedOfficeMetadata, invalidateDepartmentsCache } from "@/lib/db/cache";
import { AppError } from "@/lib/http/errors";
import { getDbErrorCode } from "@/lib/http/guard";
import { logWarn } from "@/lib/http/logger";
import { sendAccountChangedEmail, sendSetupLinkEmail } from "@/lib/mail";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import type { CorrectionReason } from "@/lib/ui/correction-form";
import { pickPolicyInEffect } from "@/lib/db/policy-in-effect";
import { getOfficeHolidayDates, getOfficeWorkdays } from "@/lib/db/workdays";
import { workdaysBetween } from "@/lib/ui/dtr";
import { formatClock, formatShortDate, officeDateIso } from "@/lib/ui/format";
import { DEFAULT_REQUIRED_HOURS } from "@/lib/ui/intern-form";
import { checkPassword } from "@/lib/ui/password";
import { scanRefusalLabel } from "@/lib/ui/scan-flags";
import type { StatusKind } from "@/lib/ui/status";
import type {
  DepartmentRowVM,
  HistoryDayVM,
  HrTeamVM,
  HrUserRowVM,
  InternAccountTab,
  InternListRowVM,
  InternListVM,
  InternProfileVM,
  RefusedScanVM,
  SetupLinkVM,
} from "@/lib/ui/view-models";
import { aggregateDayCredits, correctionCreditGain, dateToIso, policyToUiRules } from "@/modules/attendance/credit";
import { recordAuditEvent } from "@/modules/audit";

const SETUP_TOKEN_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours
const PAGE_SIZE = 25;

/** Whether an email went out, so HR can be told when it did not. */
async function delivered(send: () => Promise<unknown>): Promise<boolean> {
  try {
    await send();
    return true;
  } catch {
    return false;
  }
}

function mailFailed(): AppError {
  return new AppError(502, "MAIL_DELIVERY_FAILED", "The email could not be sent.", true);
}

/** An account without a password was never activated, so enabling it leaves it pending. */
async function enabledStatus(tx: Prisma.TransactionClient, userId: string): Promise<"ACTIVE" | "PENDING"> {
  const credential = await tx.account.findFirst({ where: { userId, providerId: "credential" } });
  return credential?.password ? "ACTIVE" : "PENDING";
}

export interface ProvisionInternInput {
  readonly actorId: string;
  readonly clientRequestId: string;
  readonly email: string;
  readonly name: string;
  readonly departmentId?: string;
  readonly department?: string;
  readonly officeId?: string;
  readonly requiredMinutes: number;
  readonly startDate: string;
  readonly endDate?: string | null;
  readonly correlationId: string;
}

export interface ProvisionInternResult {
  readonly id: string;
  readonly userId: string;
  readonly internshipId: string;
  readonly status: "PENDING" | "ACTIVE";
  /** False when the setup email could not be sent. */
  readonly emailSent?: boolean;
}

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function createRawSetupToken(): string {
  return randomBytes(32).toString("base64url");
}

function setupIdentifier(userId: string): string {
  return `setup:${userId}`;
}

function buildAppUrl(path: string): string {
  const base = (process.env.APP_ORIGIN || process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}

function formatExpiryLabel(expiresAt: Date, timeZone: string): string {
  const datePart = formatShortDate(officeDateIso(expiresAt, timeZone));
  const timePart = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(expiresAt);
  return `${datePart} at ${timePart}`;
}

/**
 * Emails someone a new setup or reset link. Their previous link keeps working
 * until the email has gone out: if sending fails, only the unsent link is
 * removed, nothing is recorded as sent, and MAIL_DELIVERY_FAILED is thrown.
 */
async function sendReplacementSetupLink(input: {
  readonly userId: string;
  readonly send: (link: { readonly setupUrl: string; readonly expiresAt: Date }) => Promise<unknown>;
  /** Runs in the transaction that retires the older links, e.g. for the audit entry. */
  readonly onSent: (tx: Prisma.TransactionClient) => Promise<void>;
}): Promise<Date> {
  const rawToken = createRawSetupToken();
  const expiresAt = new Date(Date.now() + SETUP_TOKEN_TTL_MS);
  const identifier = setupIdentifier(input.userId);
  const created = await prisma.verification.create({
    data: { identifier, value: hashToken(rawToken), expiresAt },
  });

  const setupUrl = buildAppUrl(`/set-password?token=${encodeURIComponent(rawToken)}`);
  if (!(await delivered(() => input.send({ setupUrl, expiresAt })))) {
    // Nobody received this link, so it should not stay usable.
    await prisma.verification.deleteMany({ where: { id: created.id } }).catch(() => {
      logWarn("accounts.unsent_setup_link_not_removed", { userId: input.userId });
    });
    throw mailFailed();
  }

  const sentAt = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.verification.deleteMany({ where: { identifier, id: { not: created.id } } });
    await tx.user.update({ where: { id: input.userId }, data: { setupLinkSentAtUtc: sentAt } });
    await input.onSent(tx);
  });
  return sentAt;
}

/**
 * The link for a new invite, sent the same way as a replacement. Returns when
 * it went out, or null when the email failed (nothing is then recorded as sent).
 */
async function sendInviteSetupLink(input: {
  readonly userId: string;
  readonly send: (link: { readonly setupUrl: string; readonly expiresAt: Date }) => Promise<unknown>;
}): Promise<Date | null> {
  try {
    return await sendReplacementSetupLink({ ...input, onSent: async () => {} });
  } catch (error) {
    if (error instanceof AppError && error.code === "MAIL_DELIVERY_FAILED") return null;
    throw error;
  }
}

function mapReasonCategory(category: CorrectionReasonCategory): CorrectionReason {
  switch (category) {
    case "MISSED_CLOCK_IN":
      return "missed_clock_in";
    case "MISSED_CLOCK_OUT":
      return "missed_clock_out";
    case "WRONG_ACTION":
      return "wrong_action";
    case "TECHNICAL_ISSUE":
      return "technical_issue";
    default:
      return "other";
  }
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase())
    .slice(0, 2)
    .join("");
}

export async function provisionIntern(input: ProvisionInternInput): Promise<ProvisionInternResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const trimmedName = input.name.trim();
  if (!trimmedName || !normalizedEmail.includes("@")) {
    throw new AppError(400, "VALIDATION_ERROR", "Valid name and email are required.", false);
  }
  if (!Number.isInteger(input.requiredMinutes) || input.requiredMinutes <= 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Required minutes must be a positive integer.", false);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) {
    throw new AppError(400, "VALIDATION_ERROR", "Start date must be YYYY-MM-DD.", false);
  }
  if (input.endDate && (!/^\d{4}-\d{2}-\d{2}$/.test(input.endDate) || input.endDate < input.startDate)) {
    throw new AppError(400, "VALIDATION_ERROR", "End date must be on or after start date.", false);
  }

  // Idempotent replay check before creating new rows
  const existingByKey = await prisma.internship.findUnique({
    where: { provisionKey: input.clientRequestId },
    include: { intern: { select: { id: true, status: true } } },
  });
  if (existingByKey) {
    return {
      id: existingByKey.intern.id,
      userId: existingByKey.intern.id,
      internshipId: existingByKey.id,
      status: existingByKey.intern.status === "ACTIVE" ? "ACTIVE" : "PENDING",
    };
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const department = input.departmentId
      ? await tx.department.findUnique({ where: { id: input.departmentId } })
      : input.department
        ? await tx.department.findFirst({
            where: { name: { equals: input.department.trim(), mode: "insensitive" } },
          })
        : null;

    if (!department) {
      throw new AppError(404, "DEPARTMENT_NOT_FOUND", "Department not found.", false);
    }
    if (!department.active) {
      throw new AppError(400, "DEPARTMENT_INACTIVE", "Department is inactive.", false);
    }

    const office = input.officeId
      ? await tx.office.findUnique({ where: { id: input.officeId } })
      : await tx.office.findFirst({ orderBy: { createdAt: "asc" } });
    if (!office) {
      throw new AppError(503, "OFFICE_NOT_CONFIGURED", "Office is not configured.", false);
    }

    const existingUser = await tx.user.findUnique({
      where: { email: normalizedEmail },
      include: { internships: { where: { status: "ACTIVE" } } },
    });

    let userId: string;
    if (existingUser) {
      if (existingUser.status !== "PENDING" || existingUser.internships.length > 0) {
        throw new AppError(409, "EMAIL_TAKEN", "That email already has an account.", false);
      }
      // Their older link keeps working until the new email has gone out.
      const updatedUser = await tx.user.update({
        where: { id: existingUser.id },
        data: { name: trimmedName },
      });
      userId = updatedUser.id;
    } else {
      const createdUser = await tx.user.create({
        data: {
          email: normalizedEmail,
          name: trimmedName,
          role: "INTERN",
          status: "PENDING",
          emailVerified: false,
        },
      });
      userId = createdUser.id;
    }

    const startDate = new Date(`${input.startDate}T00:00:00Z`);
    const endDate = input.endDate ? new Date(`${input.endDate}T00:00:00Z`) : null;

    const internship = await tx.internship.create({
      data: {
        internUserId: userId,
        departmentId: department.id,
        officeId: office.id,
        requiredMinutes: input.requiredMinutes,
        startDate,
        endDate,
        status: "ACTIVE",
        provisionKey: input.clientRequestId,
      },
    });

    await tx.internshipAssignment.create({
      data: {
        internshipId: internship.id,
        departmentId: department.id,
        officeId: office.id,
        effectiveFromDate: startDate,
      },
    });

    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "account.intern_provisioned",
      resourceType: "user",
      resourceId: userId,
      afterValues: {
        internshipId: internship.id,
        departmentId: department.id,
        departmentName: department.name,
        requiredMinutes: internship.requiredMinutes,
        startDate: input.startDate,
        status: "PENDING",
        summary: `Added intern ${trimmedName} (${department.name})`,
      },
      correlationId: input.correlationId,
    });

    return {
      userId,
      internshipId: internship.id,
      timeZone: office.timezone,
    };
  });

  // Deliver email outside database transaction so SMTP latency never holds DB locks
  const sentAt = await sendInviteSetupLink({
    userId: txResult.userId,
    send: ({ setupUrl, expiresAt }) =>
      sendSetupLinkEmail({
        to: normalizedEmail,
        firstName: trimmedName.split(/\s+/)[0] || trimmedName,
        role: "INTERN",
        setupUrl,
        expiresLabel: formatExpiryLabel(expiresAt, txResult.timeZone),
      }),
  });

  return {
    id: txResult.userId,
    userId: txResult.userId,
    internshipId: txResult.internshipId,
    status: "PENDING",
    emailSent: sentAt !== null,
  };
}

export async function getSetupLinkByToken(rawToken: string | undefined): Promise<SetupLinkVM | null> {
  if (!rawToken || rawToken.trim().length < 16) return null;
  const verification = await prisma.verification.findFirst({
    where: {
      value: hashToken(rawToken.trim()),
      identifier: { startsWith: "setup:" },
      expiresAt: { gt: new Date() },
    },
  });
  if (!verification) return null;

  const userId = verification.identifier.slice("setup:".length);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      internships: {
        where: { status: "ACTIVE" },
        include: {
          department: { select: { name: true } },
          office: { select: { timezone: true } },
        },
        take: 1,
      },
    },
  });
  if (!user || user.status === "DISABLED") return null;

  const activeInternship = user.internships[0];
  const timeZone = activeInternship?.office.timezone ?? "Asia/Manila";

  return {
    email: user.email,
    firstName: user.name.split(/\s+/)[0] || user.name,
    role: user.role,
    // Same signal that picked the email's wording when HR sent the link.
    purpose: user.status === "ACTIVE" ? "reset" : "setup",
    department: activeInternship?.department.name,
    startDateIso: activeInternship ? dateToIso(activeInternship.startDate) : undefined,
    expiresLabel: formatExpiryLabel(verification.expiresAt, timeZone),
  };
}

export async function redeemSetupToken(input: {
  readonly token: string;
  readonly newPassword: string;
  readonly correlationId: string;
  readonly privacyNoticeVersion?: string;
}): Promise<{ readonly userId: string; readonly email: string; readonly role: UserRole }> {
  const tokenHash = hashToken(input.token.trim());
  const verification = await prisma.verification.findFirst({
    where: {
      value: tokenHash,
      identifier: { startsWith: "setup:" },
      expiresAt: { gt: new Date() },
    },
  });
  if (!verification) {
    throw new AppError(400, "TOKEN_EXPIRED", "This setup link has expired or was already used.", false);
  }

  const userId = verification.identifier.slice("setup:".length);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.status === "DISABLED") {
    throw new AppError(400, "TOKEN_EXPIRED", "This setup link is no longer valid.", false);
  }

  // Checked before the one-time link is consumed, so the intern can simply try again.
  if (user.role === "INTERN" && input.privacyNoticeVersion !== PRIVACY_NOTICE_VERSION) {
    throw new AppError(422, "PRIVACY_NOT_ACKNOWLEDGED", "Read and accept the privacy notice first.", false);
  }

  const check = checkPassword({ password: input.newPassword, repeat: input.newPassword, email: user.email });
  if (!check.allMet) {
    throw new AppError(400, "PASSWORD_TOO_SHORT", "Password does not meet security requirements.", false);
  }

  const passwordHash = await hashPassword(input.newPassword);

  await prisma.$transaction(async (tx) => {
    const deleted = await tx.verification.deleteMany({
      where: { id: verification.id },
    });
    if (deleted.count === 0) {
      throw new AppError(400, "TOKEN_EXPIRED", "This setup link has already been redeemed.", false);
    }
    // An older link may still be live while a replacement was being emailed.
    await tx.verification.deleteMany({ where: { identifier: setupIdentifier(user.id) } });

    const existingCredential = await tx.account.findFirst({
      where: { userId: user.id, providerId: "credential" },
    });
    if (existingCredential) {
      await tx.account.update({
        where: { id: existingCredential.id },
        data: { password: passwordHash },
      });
    } else {
      await tx.account.create({
        data: {
          accountId: user.id,
          providerId: "credential",
          userId: user.id,
          password: passwordHash,
        },
      });
    }

    await tx.user.update({
      where: { id: user.id },
      data: {
        status: "ACTIVE",
        emailVerified: true,
      },
    });

    // A new password ends sessions opened with the old one.
    await tx.session.deleteMany({ where: { userId: user.id } });

    // Same signal as the link's wording: an active account was reset, a pending one set up.
    const isReset = user.status === "ACTIVE";
    await recordAuditEvent(tx, {
      actorId: user.id,
      action: isReset ? "account.password_changed" : "account.activated",
      resourceType: "user",
      resourceId: user.id,
      beforeValues: { status: user.status },
      afterValues: {
        status: "ACTIVE",
        ...(user.role === "INTERN" ? { privacyNoticeVersion: PRIVACY_NOTICE_VERSION } : {}),
        summary: isReset ? `${user.name} set a new password from a reset link` : `${user.name} completed password setup`,
      },
      correlationId: input.correlationId,
    });
  });

  return { userId: user.id, email: user.email, role: user.role };
}

export async function resendSetupLink(input: {
  readonly actorId: string;
  readonly internUserId: string;
  readonly correlationId: string;
}): Promise<{ readonly sentAtUtc: string }> {
  const user = await prisma.user.findUnique({
    where: { id: input.internUserId },
    include: {
      internships: {
        include: { office: { select: { timezone: true } } },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!user || user.role !== "INTERN") {
    throw new AppError(404, "INTERN_NOT_FOUND", "Intern account not found.", false);
  }
  if (user.status === "DISABLED") {
    throw new AppError(409, "ACCOUNT_DISABLED", "Enable the account before sending a setup link.", false);
  }

  const timeZone = user.internships[0]?.office.timezone ?? "Asia/Manila";
  const sentAt = await sendReplacementSetupLink({
    userId: user.id,
    send: ({ setupUrl, expiresAt }) =>
      sendSetupLinkEmail({
        to: user.email,
        firstName: user.name.split(/\s+/)[0] || user.name,
        role: "INTERN",
        purpose: user.status === "ACTIVE" ? "reset" : "setup",
        setupUrl,
        expiresLabel: formatExpiryLabel(expiresAt, timeZone),
      }),
    onSent: (tx) =>
      recordAuditEvent(tx, {
        actorId: input.actorId,
        action: user.status === "ACTIVE" ? "account.password_reset" : "account.setup_link_resent",
        resourceType: "user",
        resourceId: user.id,
        afterValues: {
          summary:
            user.status === "ACTIVE"
              ? `Issued a password reset link for ${user.name}`
              : `Issued a new setup link for ${user.name}`,
        },
        correlationId: input.correlationId,
      }),
  });

  return { sentAtUtc: sentAt.toISOString() };
}

export async function revokeUserSessions(input: {
  readonly actorId: string;
  readonly targetUserId: string;
  readonly correlationId: string;
}): Promise<{ readonly sessionsEnded: number }> {
  const user = await prisma.user.findUnique({ where: { id: input.targetUserId } });
  if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found.", false);

  const deleted = await prisma.$transaction(async (tx) => {
    const res = await tx.session.deleteMany({ where: { userId: user.id } });
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "account.sessions_revoked",
      resourceType: "user",
      resourceId: user.id,
      afterValues: {
        sessionsEnded: res.count,
        summary: `Signed out ${user.name} from ${res.count} device(s)`,
      },
      correlationId: input.correlationId,
    });
    return res.count;
  });

  return { sessionsEnded: deleted };
}

export async function setUserDisabled(input: {
  readonly actorId: string;
  readonly targetUserId: string;
  readonly disabled: boolean;
  readonly correlationId: string;
}): Promise<{ readonly status: "ACTIVE" | "PENDING" | "DISABLED" }> {
  const user = await prisma.user.findUnique({ where: { id: input.targetUserId } });
  if (!user || user.role !== "INTERN") {
    throw new AppError(404, "INTERN_NOT_FOUND", "Intern account not found.", false);
  }

  const nextStatus = await prisma.$transaction(async (tx) => {
    const nextStatus = input.disabled ? ("DISABLED" as const) : await enabledStatus(tx, user.id);
    await tx.user.update({
      where: { id: user.id },
      data: { status: nextStatus },
    });
    if (input.disabled) {
      await tx.session.deleteMany({ where: { userId: user.id } });
    }
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: input.disabled ? "account.disabled" : "account.enabled",
      resourceType: "user",
      resourceId: user.id,
      beforeValues: { status: user.status },
      afterValues: {
        status: nextStatus,
        summary: `${input.disabled ? "Disabled" : "Re-enabled"} ${user.name}'s account`,
      },
      correlationId: input.correlationId,
    });
    return nextStatus;
  });

  return { status: nextStatus };
}

/** Shown in the audit log for what a deleted intern did themselves. */
export const DELETED_INTERN_LABEL = "Deleted intern";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Deletes an intern and everything that belongs to them: sign-ins, password,
 * setup links, internships, scans (with their selfies), sessions, corrections
 * with their reviews and comments. HR must type the intern's name to confirm.
 * One audit entry remains; the intern's own audit rows are labelled
 * "Deleted intern" instead of showing as the system.
 */
export async function deleteIntern(input: {
  readonly actorId: string;
  readonly targetUserId: string;
  readonly confirmName: string;
  readonly correlationId: string;
}): Promise<{ readonly name: string }> {
  const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  try {
    return await prisma.$transaction(async (tx) => {
      // Lock the intern and everything new rows would point at, so a scan or
      // correction sent during the delete waits for it instead of slipping in.
      const [user] = await tx.$queryRaw<{ id: string; name: string; email: string; role: string; status: string }[]>`
        SELECT id, name, email, role::text AS role, status::text AS status FROM "user" WHERE id = ${input.targetUserId}::uuid FOR UPDATE`;
      if (!user || user.role !== "INTERN") {
        throw new AppError(404, "INTERN_NOT_FOUND", "Intern account not found.", false);
      }
      if (normalize(input.confirmName) !== normalize(user.name)) {
        throw new AppError(400, "NAME_MISMATCH", "Type the intern's full name to confirm.", false);
      }
      const internshipIds = (
        await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "internship" WHERE intern_user_id = ${user.id}::uuid FOR UPDATE`
      ).map((row) => row.id);
      const sessionIds = (
        await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "attendance_session" WHERE internship_id = ANY(${internshipIds}::uuid[]) FOR UPDATE`
      ).map((row) => row.id);
      const requestIds = (
        await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "correction_request" WHERE internship_id = ANY(${internshipIds}::uuid[]) FOR UPDATE`
      ).map((row) => row.id);

      // Most links are ON DELETE RESTRICT, so children go before parents.
      const byInternship = { internshipId: { in: internshipIds } };
      const byRequest = { correctionRequestId: { in: requestIds } };
      const reviewIds = (await tx.hrReview.findMany({ where: byRequest, select: { id: true } })).map((row) => row.id);
      const scans = await tx.attendanceScan.count({ where: byInternship });
      await tx.attendanceRevision.deleteMany({ where: { OR: [{ sessionId: { in: sessionIds } }, { reviewId: { in: reviewIds } }] } });
      await tx.jevAssessment.deleteMany({ where: byRequest });
      await tx.reviewJob.deleteMany({ where: byRequest });
      await tx.correctionComment.deleteMany({ where: byRequest });
      await tx.hrReview.deleteMany({ where: byRequest });
      await tx.correctionRequest.deleteMany({ where: byInternship });
      await tx.attendanceScan.deleteMany({ where: byInternship });
      await tx.scanIntent.deleteMany({ where: { OR: [byInternship, { actorId: user.id }] } });
      await tx.attendanceSession.deleteMany({ where: byInternship });
      await tx.scanReceipt.deleteMany({ where: { actorId: user.id } });
      await tx.internshipAssignment.deleteMany({ where: byInternship });
      await tx.internship.deleteMany({ where: { id: { in: internshipIds } } });
      await tx.verification.deleteMany({ where: { identifier: setupIdentifier(user.id) } });

      // Their own audit rows lose the actor link below; keep them readable.
      await tx.$executeRaw`
        UPDATE "audit_event"
        SET "after_values" = COALESCE("after_values", '{}'::jsonb) || jsonb_build_object('actorLabel', ${DELETED_INTERN_LABEL}::text)
        WHERE "actor_id" = ${user.id}::uuid`;
      // No email address of theirs stays in the log. Only rows about them or by
      // them are touched: drop "email" fields (old addresses from corrections
      // included), then blank any value that is exactly their address.
      const about = [user.id, ...internshipIds];
      const quoted = JSON.stringify(user.email);
      await tx.$executeRaw`
        UPDATE "audit_event"
        SET "before_values" = replace(("before_values" - 'email')::text, ${quoted}, '"deleted email"')::jsonb,
            "after_values" = replace(("after_values" - 'email')::text, ${quoted}, '"deleted email"')::jsonb
        WHERE "resource_id" = ANY(${about}::text[]) OR "actor_id" = ${user.id}::uuid`;

      // Sign-ins and the password go with the user (ON DELETE CASCADE).
      await tx.user.delete({ where: { id: user.id } });

      await recordAuditEvent(tx, {
        actorId: input.actorId,
        action: "intern.deleted",
        resourceType: "user",
        resourceId: user.id,
        beforeValues: { status: user.status },
        afterValues: {
          summary: `Deleted ${user.name} and their records (${plural(scans, "scan")}, ${plural(sessionIds.length, "session")}, ${plural(requestIds.length, "correction")})`,
        },
        correlationId: input.correlationId,
      });
      return { name: user.name };
    }, { timeout: 30_000, maxWait: 10_000 });
  } catch (error) {
    // A row the locks could not hold back (rare): nothing was deleted, so ask HR to retry.
    const code = getDbErrorCode(error);
    // P2003 from Prisma, 23503 (foreign key violation) from PostgreSQL itself.
    if (code === "P2003" || code === "23503") {
      throw new AppError(409, "INTERN_BUSY", "The intern was using the app just now. Try deleting again.", true);
    }
    // P2028: the transaction ran past its time limit; nothing was deleted.
    if (code === "P2028") {
      throw new AppError(503, "DELETE_TIMED_OUT", "Deleting took too long and nothing was removed. Try again.", true);
    }
    throw error;
  }
}

export async function updateIntern(input: {
  readonly actorId: string;
  readonly targetUserId: string;
  readonly expectedAttendanceVersion?: number;
  readonly departmentId?: string;
  readonly requiredMinutes?: number;
  readonly endDate?: string | null;
  readonly status?: InternshipStatus;
  readonly name?: string;
  readonly email?: string;
  readonly correlationId: string;
}): Promise<{ readonly internshipId: string; readonly attendanceVersion: number; readonly emailSent?: boolean }> {
  const name = input.name?.trim();
  const email = input.email?.trim().toLowerCase();
  if (name !== undefined && (name.length < 2 || name.length > 100)) {
    throw new AppError(400, "VALIDATION_ERROR", "Name must be between 2 and 100 characters.", false);
  }
  if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError(400, "VALIDATION_ERROR", "Enter a valid email address.", false);
  }

  const notices: { to: string; firstName: string; name: string; email: string }[] = [];
  const result = await prisma.$transaction(async (tx) => {
    const internship = await tx.internship.findFirst({
      where: { internUserId: input.targetUserId },
      include: {
        intern: { select: { name: true, email: true } },
        department: { select: { name: true } },
        office: { select: { timezone: true } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    });
    if (!internship) {
      throw new AppError(404, "INTERNSHIP_NOT_FOUND", "Internship not found.", false);
    }

    await tx.$queryRaw`SELECT id FROM "internship" WHERE id = ${internship.id}::uuid FOR UPDATE`;

    if (
      input.expectedAttendanceVersion !== undefined &&
      internship.attendanceVersion !== input.expectedAttendanceVersion
    ) {
      throw new AppError(409, "STALE_VERSION", "Intern record changed. Refresh before saving.", false);
    }

    const current = internship.intern;
    const nextName = name && name !== current.name ? name : undefined;
    const nextEmail = email && email !== current.email ? email : undefined;
    if (nextName || nextEmail) {
      if (nextEmail && (await tx.user.findUnique({ where: { email: nextEmail } }))) {
        throw new AppError(409, "EMAIL_TAKEN", "That email already has an account.", false);
      }
      await tx.user.update({
        where: { id: input.targetUserId },
        data: { ...(nextName ? { name: nextName } : {}), ...(nextEmail ? { email: nextEmail } : {}) },
      });
      // Sessions and setup links belong to the old address.
      if (nextEmail) {
        await tx.session.deleteMany({ where: { userId: input.targetUserId } });
        await tx.verification.deleteMany({ where: { identifier: setupIdentifier(input.targetUserId) } });
      }
      const details = { name: nextName ?? current.name, email: nextEmail ?? current.email };
      await recordAuditEvent(tx, {
        actorId: input.actorId,
        action: "account.intern_identity_updated",
        resourceType: "user",
        resourceId: input.targetUserId,
        beforeValues: { name: current.name, email: current.email },
        afterValues: {
          ...details,
          summary: `Corrected ${nextEmail ? "sign-in email" : "name"} for ${details.name}`,
        },
        correlationId: input.correlationId,
      });
      for (const to of nextEmail ? [nextEmail, current.email] : [current.email]) {
        notices.push({ to, firstName: details.name.split(/\s+/)[0] || details.name, ...details });
      }
    }

    let nextDeptName = internship.department.name;
    if (input.departmentId && input.departmentId !== internship.departmentId) {
      const dept = await tx.department.findUnique({ where: { id: input.departmentId } });
      if (!dept) throw new AppError(404, "DEPARTMENT_NOT_FOUND", "Department not found.", false);
      if (!dept.active) throw new AppError(400, "DEPARTMENT_INACTIVE", "Target department is inactive.", false);
      nextDeptName = dept.name;

      const todayIso = officeDateIso(new Date(), internship.office.timezone);
      const todayDate = new Date(`${todayIso}T00:00:00Z`);

      await tx.internshipAssignment.updateMany({
        where: { internshipId: internship.id, effectiveToDate: null },
        data: { effectiveToDate: todayDate },
      });
      await tx.internshipAssignment.create({
        data: {
          internshipId: internship.id,
          departmentId: dept.id,
          officeId: internship.officeId,
          effectiveFromDate: todayDate,
        },
      });
    }

    const nextEndDate =
      input.endDate === undefined
        ? internship.endDate
        : input.endDate === null
          ? null
          : new Date(`${input.endDate}T00:00:00Z`);

    if (nextEndDate && nextEndDate < internship.startDate) {
      throw new AppError(400, "VALIDATION_ERROR", "End date cannot be before start date.", false);
    }

    const updated = await tx.internship.update({
      where: { id: internship.id },
      data: {
        ...(input.departmentId ? { departmentId: input.departmentId } : {}),
        ...(input.requiredMinutes !== undefined ? { requiredMinutes: input.requiredMinutes } : {}),
        ...(input.endDate !== undefined ? { endDate: nextEndDate } : {}),
        ...(input.status ? { status: input.status } : {}),
        attendanceVersion: { increment: 1 },
      },
    });

    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "internship.updated",
      resourceType: "internship",
      resourceId: updated.id,
      beforeValues: {
        departmentId: internship.departmentId,
        requiredMinutes: internship.requiredMinutes,
        status: internship.status,
      },
      afterValues: {
        departmentId: updated.departmentId,
        departmentName: nextDeptName,
        requiredMinutes: updated.requiredMinutes,
        status: updated.status,
        summary: `Updated internship for ${nextName ?? internship.intern.name}`,
      },
      correlationId: input.correlationId,
    });

    return { internshipId: updated.id, attendanceVersion: updated.attendanceVersion };
  });

  if (!notices.length) return result;
  const sent = await Promise.all(notices.map((notice) => delivered(() => sendAccountChangedEmail(notice))));
  return { ...result, emailSent: sent.every(Boolean) };
}

export async function getMe(actor: AuthenticatedActor) {
  const activeInternship =
    actor.role === "INTERN"
      ? await prisma.internship.findFirst({
          where: { internUserId: actor.userId, status: "ACTIVE" },
          include: {
            department: { select: { id: true, name: true } },
            office: { select: { id: true, name: true, timezone: true } },
          },
        })
      : null;

  return {
    user: {
      id: actor.userId,
      name: actor.name,
      email: actor.email,
      role: actor.role,
      status: actor.status,
    },
    internship: activeInternship
      ? {
          id: activeInternship.id,
          departmentId: activeInternship.departmentId,
          departmentName: activeInternship.department.name,
          officeId: activeInternship.officeId,
          officeName: activeInternship.office.name,
          timeZone: activeInternship.office.timezone,
          requiredMinutes: activeInternship.requiredMinutes,
          startDateIso: dateToIso(activeInternship.startDate),
          endDateIso: activeInternship.endDate ? dateToIso(activeInternship.endDate) : null,
          status: activeInternship.status,
          attendanceVersion: activeInternship.attendanceVersion,
        }
      : null,
    capabilities: {
      canScan: actor.role === "INTERN" && actor.status === "ACTIVE" && Boolean(activeInternship),
      canReview: can(actor.role, "review_corrections") && actor.status === "ACTIVE",
    },
  };
}

export async function listInterns(filters: {
  readonly tab?: InternAccountTab;
  readonly query?: string;
  readonly department?: string | null;
  readonly page?: number;
}): Promise<InternListVM> {
  // Phase 1 (Filter-First, Zero Sessions): fetch lightweight intern profiles only.
  const [office, departments, users] = await Promise.all([
    getCachedOfficeMetadata(),
    getCachedDepartments(),
    prisma.user.findMany({
      where: { role: "INTERN" },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        setupLinkSentAtUtc: true,
        internships: {
          select: {
            id: true,
            status: true,
            requiredMinutes: true,
            startDate: true,
            endDate: true,
            department: { select: { name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
      orderBy: { name: "asc" },
    }),
  ]);

  const activeDepartmentNames = departments.filter((d) => d.active).map((d) => d.name);
  const allDepartmentNames = departments.map((d) => d.name);

  type CandidateRow = Omit<InternListRowVM, "creditedMinutes"> & { readonly internshipId: string };

  const allCandidates: CandidateRow[] = users.flatMap((user) => {
    const internship = user.internships[0];
    if (!internship) return [];

    let tab: Exclude<InternAccountTab, "all">;
    let status: StatusKind;
    if (user.status === "DISABLED") {
      tab = "disabled";
      status = { type: "account", value: "DISABLED" };
    } else if (user.status === "PENDING") {
      tab = "pending";
      status = { type: "account", value: "PENDING" };
    } else if (internship.status === "COMPLETED") {
      tab = "finished";
      status = { type: "internship", value: "COMPLETED" };
    } else {
      tab = "active";
      status = { type: "account", value: "ACTIVE" };
    }

    return [
      {
        internshipId: internship.id,
        id: user.id,
        name: user.name,
        email: user.email,
        department: internship.department.name,
        requiredMinutes: internship.requiredMinutes,
        startDateIso: dateToIso(internship.startDate),
        endDateIso: internship.endDate ? dateToIso(internship.endDate) : null,
        tab,
        status,
        setupLinkSentIso:
          tab === "pending" && user.setupLinkSentAtUtc
            ? officeDateIso(user.setupLinkSentAtUtc, office?.timezone ?? "Asia/Manila")
            : undefined,
      },
    ];
  });

  const counts: Record<InternAccountTab, number> = {
    all: allCandidates.length,
    active: allCandidates.filter((r) => r.tab === "active").length,
    pending: allCandidates.filter((r) => r.tab === "pending").length,
    finished: allCandidates.filter((r) => r.tab === "finished").length,
    disabled: allCandidates.filter((r) => r.tab === "disabled").length,
  };

  const validTabs: InternAccountTab[] = ["all", "active", "pending", "finished", "disabled"];
  const tab = filters.tab && validTabs.includes(filters.tab) ? filters.tab : "all";
  const query = (filters.query ?? "").trim();
  const department = filters.department && allDepartmentNames.includes(filters.department) ? filters.department : null;
  const needle = query.toLowerCase();

  const filteredRows = allCandidates.filter(
    (row) =>
      (tab === "all" || row.tab === tab) &&
      (!department || row.department === department) &&
      (!needle || row.name.toLowerCase().includes(needle) || row.email.toLowerCase().includes(needle)),
  );

  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pagedCandidates = filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Phase 2 (Hydrate-Only-Current-Page): fetch COMPLETE sessions ONLY for the <= 25 visible interns.
  const pageInternshipIds = pagedCandidates.map((c) => c.internshipId);
  const pageSessions =
    pageInternshipIds.length > 0
      ? await prisma.attendanceSession.findMany({
          where: { internshipId: { in: pageInternshipIds }, status: "COMPLETE" },
          include: { policyVersion: true },
        })
      : [];

  const sessionsByInternship = new Map<string, typeof pageSessions>();
  for (const s of pageSessions) {
    const arr = sessionsByInternship.get(s.internshipId);
    if (arr) arr.push(s);
    else sessionsByInternship.set(s.internshipId, [s]);
  }

  const paged: InternListRowVM[] = pagedCandidates.map(({ internshipId, ...rest }) => {
    const sessions = sessionsByInternship.get(internshipId) ?? [];
    const credits = aggregateDayCredits(
      sessions.map((s) => ({
        attendanceDateIso: dateToIso(s.attendanceDate),
        status: s.status,
        effectiveTimeInUtc: s.effectiveTimeInUtc,
        effectiveTimeOutUtc: s.effectiveTimeOutUtc,
        timezoneSnapshot: s.timezoneSnapshot,
        policyVersion: s.policyVersion,
      })),
      rest.requiredMinutes,
    );
    return { ...rest, creditedMinutes: credits.totalCreditedMinutes };
  });

  return {
    tab,
    query,
    department,
    counts,
    rows: paged,
    total: filteredRows.length,
    hasNextPage: filteredRows.length > page * PAGE_SIZE,
    page,
    departments: activeDepartmentNames,
    departmentOptions: departments.filter((d) => d.active).map((d) => ({ id: d.id, name: d.name })),
    officeLabel: office ? `${office.name} · ${office.timezone}` : "Office not configured",
    defaultRequiredMinutes: DEFAULT_REQUIRED_HOURS * 60,
  };
}

export async function getInternProfile(id: string): Promise<InternProfileVM | null> {
  // Parallelize cached departments alongside the user profile query, and never pull
  // locationEvidence photo blobs for rejected scan counts.
  const [workdayList, cachedDepts, user] = await Promise.all([
    getOfficeWorkdays(),
    getCachedDepartments(),
    prisma.user.findFirst({
      where: {
        role: "INTERN",
        OR: [{ id }, { internships: { some: { id } } }],
      },
      include: {
        internships: {
          include: {
            department: true,
            office: {
              include: {
                // All published versions: pending corrections may fall under an older one.
                policyVersions: { where: { status: "PUBLISHED" }, orderBy: { version: "desc" } },
              },
            },
            assignments: {
              include: { department: { select: { name: true } } },
              orderBy: { effectiveFromDate: "desc" },
            },
            sessions: {
              include: { policyVersion: true, corrections: { orderBy: { submittedAtUtc: "desc" }, take: 1 } },
              orderBy: [{ attendanceDate: "desc" }, { effectiveTimeInUtc: "asc" }],
            },
            _count: {
              select: {
                scans: { where: { validationStatus: { in: ["REJECTED", "UNCERTAIN"] } } },
              },
            },
            correctionRequests: {
              orderBy: { submittedAtUtc: "desc" },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    }),
  ]);

  if (!user) return null;
  const internship = user.internships[0];
  if (!internship) return null;

  const timeZone = internship.office.timezone;
  const now = new Date();
  const todayIso = officeDateIso(now, timeZone);
  const nowClock = formatClock(now, timeZone);

  // Only the fields shown: location_evidence also holds the scan photos.
  const [refusedRows, holidayDates] = await Promise.all([
    prisma.$queryRaw<
      { receivedAtUtc: Date; validationStatus: "REJECTED" | "UNCERTAIN"; validationFlags: unknown; distance: number | null; accuracy: number | null }[]
    >`
      SELECT received_at_utc AS "receivedAtUtc",
             validation_status AS "validationStatus",
             validation_flags AS "validationFlags",
             (location_evidence->>'distanceMeters')::float8 AS distance,
             (location_evidence->>'accuracyMeters')::float8 AS accuracy
      FROM attendance_scan
      WHERE internship_id = ${internship.id}::uuid AND validation_status IN ('REJECTED', 'UNCERTAIN')
      ORDER BY received_at_utc DESC
      LIMIT 10`,
    getOfficeHolidayDates(internship.officeId),
  ]);
  const refusedScans: RefusedScanVM[] = refusedRows.map((row) => ({
    dateIso: officeDateIso(row.receivedAtUtc, timeZone),
    time: formatClock(row.receivedAtUtc, timeZone),
    reason: scanRefusalLabel(row.validationStatus, row.validationFlags) ?? "Refused",
    ...(row.distance !== null ? { distanceM: Math.round(row.distance) } : {}),
    ...(row.accuracy !== null ? { accuracyM: Math.round(row.accuracy) } : {}),
  }));

  const credits = aggregateDayCredits(
    internship.sessions.map((s) => ({
      attendanceDateIso: dateToIso(s.attendanceDate),
      status: s.status,
      effectiveTimeInUtc: s.effectiveTimeInUtc,
      effectiveTimeOutUtc: s.effectiveTimeOutUtc,
      timezoneSnapshot: s.timezoneSnapshot,
      policyVersion: s.policyVersion,
    })),
    internship.requiredMinutes,
  );

  const policies = internship.office.policyVersions;
  const latestPolicy = pickPolicyInEffect(policies, now) ?? undefined;
  const uiRules = latestPolicy ? policyToUiRules(latestPolicy) : null;

  // Build last-7-days timeline entries
  const cutoffDate = new Date(`${todayIso}T12:00:00Z`);
  cutoffDate.setUTCDate(cutoffDate.getUTCDate() - 6);
  const cutoffIso = cutoffDate.toISOString().slice(0, 10);

  const sessionsByDate = new Map<string, typeof internship.sessions>();
  for (const s of internship.sessions) {
    const iso = dateToIso(s.attendanceDate);
    if (iso < cutoffIso) continue;
    const arr = sessionsByDate.get(iso);
    if (arr) arr.push(s);
    else sessionsByDate.set(iso, [s]);
  }

  const recentDays: HistoryDayVM[] = Array.from(sessionsByDate.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([iso, daySessions]) => {
      const hasOpen = daySessions.some((s) => s.status === "OPEN");
      const hasReview = daySessions.some((s) => s.status === "REVIEW");
      const hasComplete = daySessions.some((s) => s.status === "COMPLETE");
      const dayCredit = credits.byDate.get(iso);
      const latestCorr = daySessions.flatMap((s) => s.corrections)[0];
      return {
        dateIso: iso,
        sessions: daySessions
          .filter((s) => s.effectiveTimeInUtc)
          .map((s) => ({
            start: formatClock(s.effectiveTimeInUtc!, s.timezoneSnapshot),
            end: s.effectiveTimeOutUtc ? formatClock(s.effectiveTimeOutUtc, s.timezoneSnapshot) : null,
          })),
        creditedMinutes: hasOpen ? null : (dayCredit?.creditedMinutes ?? 0),
        kind: hasOpen ? "open" : hasReview ? "incomplete" : hasComplete ? "complete" : "none",
        correction: latestCorr ? { id: latestCorr.id, status: latestCorr.status } : undefined,
      };
    });

  const todaySessions = internship.sessions.filter((s) => dateToIso(s.attendanceDate) === todayIso);
  const openToday = todaySessions.find((s) => s.status === "OPEN");
  const completeToday = todaySessions.find((s) => s.status === "COMPLETE");

  const activeDepartments = cachedDepts.filter((d) => d.active).map((d) => ({ id: d.id, name: d.name }));

  const openCorrections = internship.correctionRequests.filter(
    (c) => c.status === "PENDING" || c.status === "NEEDS_INFO",
  );
  // What approving each open request would add, worked out the way approval does it.
  const pendingCreditMinutes = openCorrections.reduce((sum, c) => {
    const dateIso = dateToIso(c.attendanceDate);
    return (
      sum +
      correctionCreditGain({
        dateIso,
        timeZone,
        daySessions: internship.sessions
          .filter((s) => s.status !== "VOID" && dateToIso(s.attendanceDate) === dateIso)
          .map((s) => ({ ...s, attendanceDateIso: dateIso })),
        sessionId: c.sessionId,
        proposedTimeInUtc: c.proposedTimeInUtc,
        proposedTimeOutUtc: c.proposedTimeOutUtc,
        policyFor: (timeIn) => pickPolicyInEffect(policies, timeIn) ?? policies.at(-1) ?? null,
      })
    );
  }, 0);
  const approvedCount = internship.correctionRequests.filter((c) => c.status === "APPROVED").length;
  const rejectedCount = internship.correctionRequests.filter((c) => c.status === "REJECTED").length;
  const rejectedScanCount = internship._count.scans;

  const assignments =
    internship.assignments.length > 0
      ? internship.assignments.map((a) => ({
          department: a.department.name,
          fromIso: dateToIso(a.effectiveFromDate),
          toIso: a.effectiveToDate ? dateToIso(a.effectiveToDate) : null,
        }))
      : [
          {
            department: internship.department.name,
            fromIso: dateToIso(internship.startDate),
            toIso: internship.status === "COMPLETED" && internship.endDate ? dateToIso(internship.endDate) : null,
          },
        ];

  return {
    id: user.id,
    internshipId: internship.id,
    departmentId: internship.departmentId,
    attendanceVersion: internship.attendanceVersion,
    internshipStatus: internship.status,
    availableDepartments: activeDepartments,
    name: user.name,
    initials: initialsOf(user.name),
    email: user.email,
    department: internship.department.name,
    departmentSinceIso: assignments[0]?.fromIso ?? dateToIso(internship.startDate),
    startDateIso: dateToIso(internship.startDate),
    endDateIso: internship.endDate ? dateToIso(internship.endDate) : null,
    officeName: internship.office.name,
    todayIso,
    nowClock,
    today: openToday?.effectiveTimeInUtc
      ? { status: { type: "session", value: "OPEN" }, time: formatClock(openToday.effectiveTimeInUtc, timeZone) }
      : completeToday?.effectiveTimeOutUtc
        ? { status: { type: "session", value: "COMPLETE" }, time: formatClock(completeToday.effectiveTimeOutUtc, timeZone) }
        : null,
    hours: {
      creditedMinutes: credits.totalCreditedMinutes,
      requiredMinutes: internship.requiredMinutes,
      workdaysLeft:
        internship.endDate && dateToIso(internship.endDate) >= todayIso
          ? workdaysBetween(todayIso, dateToIso(internship.endDate), workdayList, holidayDates)
          : undefined,
      pendingCorrections: openCorrections.length,
      pendingCreditMinutes,
    },
    stats:
      internship.sessions.length > 0 || internship.correctionRequests.length > 0 || rejectedScanCount > 0
        ? {
            daysAttended: credits.byDate.size,
            corrections: {
              total: internship.correctionRequests.length,
              approved: approvedCount,
              rejected: rejectedCount,
              open: openCorrections.length,
            },
            rejectedScans: rejectedScanCount,
            refusedScans,
          }
        : undefined,
    policyLabel: latestPolicy ? `Policy v${latestPolicy.version}` : "No active policy",
    schedule: uiRules ? { start: uiRules.start, end: uiRules.end } : { start: "08:00", end: "19:00" },
    account: {
      status: user.status as UserStatus,
      lastSignInLabel: user.lastSignInAtUtc
        ? `${formatShortDate(officeDateIso(user.lastSignInAtUtc, timeZone))}, ${formatClock(user.lastSignInAtUtc, timeZone)}`
        : undefined,
    },
    recentDays,
    corrections: internship.correctionRequests.map((c) => ({
      id: c.id,
      dateIso: dateToIso(c.attendanceDate),
      reason: mapReasonCategory(c.reasonCategory),
      status: { type: "correction", value: c.status },
    })),
    assignments,
  };
}

export async function listDepartments(): Promise<DepartmentRowVM[]> {
  // Counted in the database: loading every internship grew with history.
  const [office, departments, counts] = await Promise.all([
    getCachedOfficeMetadata(),
    prisma.department.findMany({
      select: { id: true, name: true, active: true, deactivatedAtUtc: true },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    }),
    prisma.$queryRaw<{ departmentId: string; activeInterns: number; settingUp: number; finished: number }[]>`
      SELECT i.department_id::text AS "departmentId",
        (COUNT(*) FILTER (WHERE i.status = 'ACTIVE' AND u.status = 'ACTIVE'))::int AS "activeInterns",
        (COUNT(*) FILTER (WHERE i.status = 'ACTIVE' AND u.status = 'PENDING'))::int AS "settingUp",
        (COUNT(*) FILTER (WHERE i.status = 'COMPLETED'))::int AS "finished"
      FROM "internship" i
      JOIN "user" u ON u.id = i.intern_user_id
      GROUP BY i.department_id`,
  ]);
  const timeZone = office?.timezone ?? "Asia/Manila";
  const countsById = new Map(counts.map((row) => [row.departmentId, row]));

  return departments.map((dept) => {
    const { activeInterns = 0, settingUp = 0, finished = 0 } = countsById.get(dept.id) ?? {};
    return {
      id: dept.id,
      name: dept.name,
      activeInterns,
      settingUp,
      finished,
      status: { type: "department", value: dept.active ? "ACTIVE" : "INACTIVE" },
      inactiveSinceIso:
        !dept.active && dept.deactivatedAtUtc ? officeDateIso(dept.deactivatedAtUtc, timeZone) : undefined,
    };
  });
}

export async function createDepartment(input: {
  readonly actorId: string;
  readonly name: string;
  readonly correlationId: string;
}): Promise<{ readonly id: string; readonly name: string }> {
  const trimmed = input.name.trim();
  if (trimmed.length < 2 || trimmed.length > 60) {
    throw new AppError(400, "VALIDATION_ERROR", "Department name must be between 2 and 60 characters.", false);
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.department.findFirst({
      where: { name: { equals: trimmed, mode: "insensitive" } },
    });
    if (existing) {
      throw new AppError(409, "NAME_TAKEN", "A department already has that name.", false);
    }

    const created = await tx.department.create({
      data: { name: trimmed, active: true },
    });
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "department.created",
      resourceType: "department",
      resourceId: created.id,
      afterValues: { name: created.name, active: true, summary: `Added department ${created.name}` },
      correlationId: input.correlationId,
    });
    invalidateDepartmentsCache();
    return { id: created.id, name: created.name };
  });
}

export async function renameDepartment(input: {
  readonly actorId: string;
  readonly id: string;
  readonly name: string;
  readonly correlationId: string;
}): Promise<{ readonly id: string; readonly name: string }> {
  const trimmed = input.name.trim();
  if (trimmed.length < 2 || trimmed.length > 60) {
    throw new AppError(400, "VALIDATION_ERROR", "Department name must be between 2 and 60 characters.", false);
  }

  return prisma.$transaction(async (tx) => {
    const current = await tx.department.findUnique({ where: { id: input.id } });
    if (!current) throw new AppError(404, "DEPARTMENT_NOT_FOUND", "Department not found.", false);

    const duplicate = await tx.department.findFirst({
      where: {
        id: { not: current.id },
        name: { equals: trimmed, mode: "insensitive" },
      },
    });
    if (duplicate) {
      throw new AppError(409, "NAME_TAKEN", "A department already has that name.", false);
    }

    const updated = await tx.department.update({
      where: { id: current.id },
      data: { name: trimmed },
    });
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "department.renamed",
      resourceType: "department",
      resourceId: updated.id,
      beforeValues: { name: current.name },
      afterValues: { name: updated.name, summary: `Renamed department "${current.name}" to "${updated.name}"` },
      correlationId: input.correlationId,
    });
    invalidateDepartmentsCache();
    return { id: updated.id, name: updated.name };
  });
}

export async function setDepartmentActive(input: {
  readonly actorId: string;
  readonly id: string;
  readonly active: boolean;
  readonly correlationId: string;
}): Promise<{ readonly active: boolean }> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.department.findUnique({ where: { id: input.id } });
    if (!current) throw new AppError(404, "DEPARTMENT_NOT_FOUND", "Department not found.", false);

    const updated = await tx.department.update({
      where: { id: current.id },
      data: {
        active: input.active,
        deactivatedAtUtc: input.active ? null : new Date(),
      },
    });
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: input.active ? "department.reactivated" : "department.deactivated",
      resourceType: "department",
      resourceId: updated.id,
      beforeValues: { active: current.active },
      afterValues: {
        active: updated.active,
        summary: `${input.active ? "Reactivated" : "Deactivated"} department ${updated.name}`,
      },
      correlationId: input.correlationId,
    });
    invalidateDepartmentsCache();
    return { active: updated.active };
  });
}

// ---------------------------------------------------------------------------
// Staff accounts (HR and IT)
// ---------------------------------------------------------------------------

type StaffRole = "HR" | "IT";
const STAFF_ROLES: StaffRole[] = ["HR", "IT"];
const isStaffRole = (role: UserRole): role is StaffRole => role === "HR" || role === "IT";

/**
 * Serializes role-wide staff membership checks (such as keeping at least one
 * active HR/IT account and inviting the very first IT account) across concurrent
 * transactions, including when zero rows for that role exist yet.
 */
async function lockStaffRole(tx: Prisma.TransactionClient, role: StaffRole): Promise<void> {
  const key = `trchr:staff_role:${role}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}

/**
 * Only IT invites IT, except the very first IT account: HR may invite it while
 * no IT account exists (or all are disabled), so the role can be set up.
 */
async function mayInviteIt(tx: Prisma.TransactionClient | typeof prisma, actorRole: UserRole): Promise<boolean> {
  if (canManageStaff(actorRole, "IT")) return true;
  if (!can(actorRole, "manage_accounts")) return false;
  return (await tx.user.count({ where: { role: "IT", status: { not: "DISABLED" } } })) === 0;
}

/** Loads a staff account the actor may manage: only IT manages IT accounts. */
async function manageableStaff(
  tx: Prisma.TransactionClient | typeof prisma,
  actorRole: UserRole,
  targetUserId: string,
) {
  const user = await tx.user.findUnique({ where: { id: targetUserId } });
  if (!user || !isStaffRole(user.role)) {
    throw new AppError(404, "HR_USER_NOT_FOUND", "Staff account not found.", false);
  }
  if (!canManageStaff(actorRole, user.role)) {
    throw new AppError(403, "FORBIDDEN", "Only IT can manage IT accounts.", false);
  }
  return { ...user, role: user.role };
}

export async function listHrUsers(currentActor?: { readonly userId: string; readonly role: UserRole }): Promise<HrTeamVM> {
  const [office, users, canInviteIt] = await Promise.all([
    getCachedOfficeMetadata(),
    prisma.user.findMany({
      where: { role: { in: STAFF_ROLES } },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        setupLinkSentAtUtc: true,
        lastSignInAtUtc: true,
      },
      orderBy: [{ status: "asc" }, { name: "asc" }],
    }),
    currentActor ? mayInviteIt(prisma, currentActor.role) : false,
  ]);
  const timeZone = office?.timezone ?? "Asia/Manila";
  const todayIso = officeDateIso(new Date(), timeZone);

  const rows: HrUserRowVM[] = users.map((u) => {
    let lastSignInLabel: string | undefined;
    if (u.lastSignInAtUtc) {
      const signInIso = officeDateIso(u.lastSignInAtUtc, timeZone);
      const clock = formatClock(u.lastSignInAtUtc, timeZone);
      lastSignInLabel = signInIso === todayIso ? `Today, ${clock}` : `${formatShortDate(signInIso)}, ${clock}`;
    }
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      status: u.status,
      role: u.role === "IT" ? "IT" : "HR",
      canManage: currentActor ? canManageStaff(currentActor.role, u.role) : true,
      isCurrentUser: u.id === currentActor?.userId,
      setupLinkSentIso: u.setupLinkSentAtUtc ? officeDateIso(u.setupLinkSentAtUtc, timeZone) : undefined,
      lastSignInLabel,
    };
  });

  return { users: rows, canInviteIt };
}

export async function inviteHrUser(input: {
  readonly actorId: string;
  /** The inviter's role: only IT may invite IT. */
  readonly actorRole: UserRole;
  /** Defaults to HR. */
  readonly role?: StaffRole;
  readonly name: string;
  readonly email: string;
  readonly correlationId: string;
}): Promise<{
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly status: "PENDING";
  /** Missing when the email failed. */
  readonly setupLinkSentIso?: string;
  readonly emailSent: boolean;
}> {
  const trimmedName = input.name.trim();
  const normalizedEmail = input.email.trim().toLowerCase();
  if (trimmedName.length < 2 || trimmedName.length > 100 || !normalizedEmail.includes("@")) {
    throw new AppError(400, "VALIDATION_ERROR", "Valid name and email are required.", false);
  }
  const role: StaffRole = input.role ?? "HR";
  if (role !== "IT" && !canManageStaff(input.actorRole, role)) {
    throw new AppError(403, "FORBIDDEN", "You do not have permission to invite staff accounts.", false);
  }

  const txResult = await prisma.$transaction(async (tx) => {
    if (role === "IT") {
      await lockStaffRole(tx, "IT");
      if (!(await mayInviteIt(tx, input.actorRole))) {
        throw new AppError(403, "FORBIDDEN", "Only IT can invite IT accounts once the first one is set up.", false);
      }
    }

    const existing = await tx.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      throw new AppError(409, "EMAIL_TAKEN", "That email already has an account.", false);
    }

    const office = await tx.office.findFirst({ select: { timezone: true }, orderBy: { createdAt: "asc" } });
    const timeZone = office?.timezone ?? "Asia/Manila";

    const created = await tx.user.create({
      data: {
        email: normalizedEmail,
        name: trimmedName,
        role,
        status: "PENDING",
        emailVerified: false,
      },
    });

    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "hr_user.invited",
      resourceType: "user",
      resourceId: created.id,
      afterValues: {
        role,
        status: "PENDING",
        summary: `Invited ${role} user ${created.name}`,
      },
      correlationId: input.correlationId,
    });

    return {
      id: created.id,
      name: created.name,
      email: created.email,
      timeZone,
    };
  });

  const sentAt = await sendInviteSetupLink({
    userId: txResult.id,
    send: ({ setupUrl, expiresAt }) =>
      sendSetupLinkEmail({
        to: txResult.email,
        firstName: txResult.name.split(/\s+/)[0] || txResult.name,
        role,
        setupUrl,
        expiresLabel: formatExpiryLabel(expiresAt, txResult.timeZone),
      }),
  });

  return {
    emailSent: sentAt !== null,
    id: txResult.id,
    name: txResult.name,
    email: txResult.email,
    status: "PENDING",
    ...(sentAt ? { setupLinkSentIso: officeDateIso(sentAt, txResult.timeZone) } : {}),
  };
}

export async function resendHrSetupLink(input: {
  readonly actorId: string;
  readonly actorRole: UserRole;
  readonly targetUserId: string;
  readonly correlationId: string;
}): Promise<{ readonly sentAtUtc: string }> {
  const user = await manageableStaff(prisma, input.actorRole, input.targetUserId);
  if (user.status === "DISABLED") {
    throw new AppError(409, "ACCOUNT_DISABLED", "Reactivate this account before sending a setup link.", false);
  }

  const office = await prisma.office.findFirst({ select: { timezone: true }, orderBy: { createdAt: "asc" } });
  const timeZone = office?.timezone ?? "Asia/Manila";
  const active = user.status === "ACTIVE";

  const sentAt = await sendReplacementSetupLink({
    userId: user.id,
    send: ({ setupUrl, expiresAt }) =>
      sendSetupLinkEmail({
        to: user.email,
        firstName: user.name.split(/\s+/)[0] || user.name,
        role: user.role,
        purpose: active ? "reset" : "setup",
        setupUrl,
        expiresLabel: formatExpiryLabel(expiresAt, timeZone),
      }),
    onSent: (tx) =>
      recordAuditEvent(tx, {
        actorId: input.actorId,
        action: active ? "account.password_reset" : "hr_user.setup_link_resent",
        resourceType: "user",
        resourceId: user.id,
        afterValues: {
          summary: active
            ? `Issued a password reset link for ${user.role} user ${user.name}`
            : `Issued a new setup link for ${user.role} user ${user.name}`,
        },
        correlationId: input.correlationId,
      }),
  });

  return { sentAtUtc: sentAt.toISOString() };
}

export async function revokeHrSessions(input: {
  readonly actorId: string;
  readonly actorRole: UserRole;
  readonly targetUserId: string;
  readonly correlationId: string;
}): Promise<{ readonly sessionsEnded: number }> {
  return prisma.$transaction(async (tx) => {
    const user = await manageableStaff(tx, input.actorRole, input.targetUserId);

    const deleted = await tx.session.deleteMany({ where: { userId: user.id } });
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "hr_user.sessions_revoked",
      resourceType: "user",
      resourceId: user.id,
      afterValues: {
        sessionsEnded: deleted.count,
        summary: `Signed ${user.role} user ${user.name} out of ${deleted.count} session(s)`,
      },
      correlationId: input.correlationId,
    });

    return { sessionsEnded: deleted.count };
  });
}

export async function setHrUserStatus(input: {
  readonly actorId: string;
  readonly actorRole: UserRole;
  readonly targetUserId: string;
  readonly status: "ACTIVE" | "DISABLED";
  readonly correlationId: string;
}): Promise<{ readonly status: "ACTIVE" | "PENDING" | "DISABLED" }> {
  return prisma.$transaction(async (tx) => {
    const target = await manageableStaff(tx, input.actorRole, input.targetUserId);

    if (input.status === "DISABLED") {
      if (target.id === input.actorId) {
        throw new AppError(409, "CANNOT_DISABLE_SELF", "You cannot disable your own account.", false);
      }
      await lockStaffRole(tx, target.role);
      // HR runs attendance and only IT manages IT, so neither may lose its last active account.
      const otherActiveCount = await tx.user.count({
        where: { role: target.role, status: "ACTIVE", id: { not: target.id } },
      });
      if (otherActiveCount === 0) {
        throw new AppError(
          409,
          target.role === "IT" ? "LAST_ACTIVE_IT" : "LAST_ACTIVE_HR",
          `At least one active ${target.role} account must remain.`,
          false,
        );
      }
    }

    const nextStatus = input.status === "DISABLED" ? ("DISABLED" as const) : await enabledStatus(tx, target.id);
    const updated = await tx.user.update({
      where: { id: target.id },
      data: { status: nextStatus },
    });

    if (input.status === "DISABLED") {
      await tx.session.deleteMany({ where: { userId: target.id } });
    }

    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "hr_user.status_changed",
      resourceType: "user",
      resourceId: target.id,
      beforeValues: { status: target.status },
      afterValues: {
        status: updated.status,
        summary: `${input.status === "DISABLED" ? "Disabled" : "Reactivated"} ${target.role} account ${target.name}`,
      },
      correlationId: input.correlationId,
    });

    return { status: nextStatus };
  });
}
