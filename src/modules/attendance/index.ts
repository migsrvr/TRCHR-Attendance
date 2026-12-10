/**
 * Attendance module (Technical Design v1.0 sections 5, 6, 7, 10, and 11).
 *
 * Implements:
 * - Scan intent issuance bound to Internship.attendanceVersion & open session.
 * - Atomic scan submission with receipt reservation, exact replay, 409 KEY_REUSED,
 *   parent Internship FOR UPDATE locking, DB-clock receivedAtUtc, location freshness
 *   & geodesic geofence verification, cross-midnight REVIEW flagging, and audit logging.
 * - Owner-only receipt recovery and read models for intern & HR dashboards.
 */

import type { AttendanceSessionStatus, Prisma } from "@prisma/client";

import type { ActiveInternActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { type CachedHoliday, getCachedDepartments, getCachedOfficeMetadata } from "@/lib/db/cache";
import { evaluateLocation, haversineDistanceMeters, type LatLng } from "@/lib/geo/distance";
import { AppError } from "@/lib/http/errors";
import { canonicalPayloadHash, getDbErrorCode, withTransientDbRetry } from "@/lib/http/guard";
import { sendCorrectionRequestedEmail } from "@/lib/mail";
import { loadQrKeyringConfig } from "@/lib/qr/signer";
import { QrVerificationError, verifyQrCredential } from "@/lib/qr/verifier";
import type { TodaySummary } from "@/lib/scan/api";
import { POLICY_IN_EFFECT_ORDER, policyInEffectWhere } from "@/lib/db/policy-in-effect";
import { getCreditedMinutesByInternship, invalidateHoursCache } from "@/lib/db/hours-cache";
import { getOfficeHolidayMap, getOfficeWorkdays } from "@/lib/db/workdays";
import { pageLimit } from "@/lib/http/page-limit";
import { hrProposalLabel } from "@/lib/ui/correction-form";
import { isWeekend, isWorkday, workdaysBetween, workdaysSoFar } from "@/lib/ui/dtr";
import { formatClock, formatShortDate, officeDateIso } from "@/lib/ui/format";
import { behindPaceRows, finishingSoonRows, paceDeltaMinutes } from "@/lib/ui/hours";
import { isOnOfficeNetwork } from "@/lib/geo/office-network";
import { formatSessionRevision } from "@/lib/ui/revision-format";
import { scanRefusalLabel, scanWarningLabels } from "@/lib/ui/scan-flags";
import type { ScanContext } from "@/lib/ui/queries/intern";
import { REVIEW_THRESHOLD_WORKDAYS, type StatusKind } from "@/lib/ui/status";
import { clockToMinutes } from "@/lib/ui/timeline";
import type {
  AttendanceDayVM,
  AttendanceRowVM,
  AttendanceStatusFilter,
  AttendanceVM,
  HistoryDayVM,
  HoursRowVM,
  HrOverviewVM,
  InternHistoryVM,
  InternHomeVM,
  NeedsYouItemVM,
  OfficeTodayItemVM,
  SessionDetailVM,
  SessionScanVM,
} from "@/lib/ui/view-models";
import {
  aggregateDayCredits,
  computeIntentExpiry,
  internshipDateGate,
  dateToIso,
  policyToUiRules,
  validateLocationFreshness,
} from "@/modules/attendance/credit";
import {
  detectSharedDeviceBuddyPunch,
  evaluateGpsIntegrity,
  hashDeviceId,
  verifyScanPhotoEvidence,
  type ScanPhotoEvidence,
} from "@/modules/attendance/security";
import { listFlaggedScanItems } from "@/modules/attendance/scan-checks";
import { readScanEvidenceSummaries, scanPhotoUrl } from "@/modules/attendance/scan-evidence";
import { recordAuditEvent } from "@/modules/audit";
import { countWaitingOnHr } from "@/modules/corrections";

export interface CreateScanIntentInput {
  readonly actorId: string;
  readonly qrToken: string;
  readonly correlationId: string;
}

export interface CreateScanIntentResult {
  readonly intentId: string;
  readonly action: "TIME_IN" | "TIME_OUT";
  readonly checkpointName: string;
  readonly expiresAtUtc: string;
  readonly serverNowUtc: string;
}

export interface SubmitScanInput {
  readonly actorId: string;
  readonly intentId: string;
  readonly requestKey: string;
  readonly location: LatLng & {
    readonly accuracyMeters: number;
    readonly capturedAtUtc: Date;
  };
  readonly photoEvidence?: ScanPhotoEvidence;
  readonly deviceId?: string;
  readonly clientIp?: string;
  readonly correlationId: string;
}

export interface SubmitScanReceiptPayload {
  readonly receiptId: string;
  readonly decision: "ACCEPTED";
  readonly action: "TIME_IN" | "TIME_OUT";
  readonly checkpointName: string;
  readonly sessionId: string;
  readonly receivedAtUtc: string;
  readonly sessionVersion: number;
  readonly attendanceVersion: number;
}

export interface SubmitScanHttpOutcome {
  readonly httpStatus: number;
  readonly body: unknown;
  readonly replayed: boolean;
}

function buildAppUrl(path: string): string {
  const base = (process.env.APP_ORIGIN || process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}${path}`;
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase())
    .slice(0, 2)
    .join("");
}

function formatCheckpointLabel(name: string, action: "TIME_IN" | "TIME_OUT"): string {
  return `${name} · ${action === "TIME_IN" ? "IN" : "OUT"}`;
}

export async function createScanIntent(input: CreateScanIntentInput): Promise<CreateScanIntentResult> {
  const qrConfig = loadQrKeyringConfig();
  let verified;
  try {
    verified = await verifyQrCredential(input.qrToken, {
      issuer: qrConfig.issuer,
      audience: qrConfig.audience,
      keyring: qrConfig.keyring,
    });
  } catch (error) {
    if (error instanceof QrVerificationError) {
      throw new AppError(422, error.code, error.message, false);
    }
    throw new AppError(422, "QR_INVALID", "Invalid QR code.", false);
  }

  return withTransientDbRetry(() =>
    prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: input.actorId },
        select: { id: true, role: true, status: true },
      });
      if (!user || user.role !== "INTERN" || user.status !== "ACTIVE") {
        throw new AppError(403, "ACCOUNT_INACTIVE", "Only active intern accounts can scan.", false);
      }

      const internship = await tx.internship.findFirst({
        where: { internUserId: user.id, status: "ACTIVE" },
      });
      if (!internship) {
        throw new AppError(403, "NO_ACTIVE_INTERNSHIP", "No active internship found.", false);
      }

      // Lock parent Internship row first (Technical Design §4 locking protocol)
      await tx.$queryRaw`SELECT id FROM "internship" WHERE id = ${internship.id}::uuid FOR UPDATE`;

      const freshInternship = await tx.internship.findUniqueOrThrow({
        where: { id: internship.id },
        include: { office: true },
      });

      const checkpoint = await tx.qrCheckpoint.findUnique({
        where: { id: verified.checkpointId },
      });
      if (!checkpoint || checkpoint.officeId !== freshInternship.officeId) {
        throw new AppError(422, "QR_INVALID", "This QR code is not valid for your office.", false);
      }
      if (!checkpoint.active || checkpoint.credentialVersion !== verified.credentialVersion) {
        throw new AppError(422, "QR_REVOKED", "This QR code has been replaced. Scan the latest office code.", false);
      }
      if (checkpoint.action !== verified.action) {
        throw new AppError(422, "QR_INVALID", "QR action mismatch.", false);
      }

      const [clockRow] = await tx.$queryRaw<{ now: Date }[]>`SELECT NOW() AS now`;
      const serverNow = clockRow?.now ?? new Date();

      if (checkpoint.credentialExpiresAtUtc && checkpoint.credentialExpiresAtUtc <= serverNow) {
        throw new AppError(422, "QR_EXPIRED", "This QR code has expired.", false);
      }

      // Require an active published policy before accepting any scan (Tech Design §7)
      const activePolicy = await tx.attendancePolicyVersion.findFirst({
        where: {
          officeId: freshInternship.officeId,
          status: "PUBLISHED",
          effectiveFromUtc: { lte: serverNow },
        },
        orderBy: { version: "desc" },
      });
      if (!activePolicy) {
        throw new AppError(422, "POLICY_NOT_CONFIGURED", "Office attendance policy is not configured.", false);
      }

      const unclosedSession = await tx.attendanceSession.findFirst({
        where: {
          internshipId: freshInternship.id,
          effectiveTimeInUtc: { not: null },
          effectiveTimeOutUtc: null,
          status: { in: ["OPEN", "REVIEW"] },
        },
      });

      const todayIso = officeDateIso(serverNow, freshInternship.office.timezone);
      // Time out stays open outside the dates so a started day can always be closed.
      if (verified.action === "TIME_IN") {
        const gate = internshipDateGate(todayIso, freshInternship.startDate, freshInternship.endDate);
        if (gate === "NOT_STARTED") {
          throw new AppError(409, "INTERNSHIP_NOT_STARTED", "Your internship has not started yet.", false);
        }
        if (gate === "ENDED") {
          throw new AppError(409, "INTERNSHIP_ENDED", "Your internship has ended.", false);
        }
      }

      if (verified.action === "TIME_IN" && unclosedSession) {
        const openDate = dateToIso(unclosedSession.attendanceDate);
        if (openDate < todayIso) {
          throw new AppError(409, "PREVIOUS_SESSION_OPEN", "An earlier day has no Time out.", false, { openDate });
        }
        throw new AppError(409, "ALREADY_TIMED_IN", "You already have an open Time in session.", false);
      }
      if (verified.action === "TIME_OUT" && !unclosedSession) {
        throw new AppError(409, "NO_OPEN_SESSION", "You do not have an open Time in session to close.", false);
      }

      const expiresAtUtc = computeIntentExpiry(verified.expiresAtUtc, serverNow);
      if (expiresAtUtc <= serverNow) {
        throw new AppError(422, "QR_EXPIRED", "This QR code has expired.", false);
      }

      const intent = await tx.scanIntent.create({
        data: {
          actorId: user.id,
          internshipId: freshInternship.id,
          checkpointId: checkpoint.id,
          actionSnapshot: verified.action,
          credentialVersion: checkpoint.credentialVersion,
          expectedAttendanceVersion: freshInternship.attendanceVersion,
          expectedSessionId: unclosedSession?.id ?? null,
          expectedSessionVersion: unclosedSession?.version ?? null,
          issuedAtUtc: serverNow,
          expiresAtUtc,
        },
      });

      return {
        intentId: intent.id,
        action: intent.actionSnapshot,
        checkpointName: formatCheckpointLabel(checkpoint.name, checkpoint.action),
        expiresAtUtc: expiresAtUtc.toISOString(),
        serverNowUtc: serverNow.toISOString(),
      };
    }),
  );
}

function makeTerminalErrorBody(
  code: string,
  message: string,
  correlationId: string,
  details?: Record<string, Prisma.InputJsonValue>,
): Prisma.InputJsonValue {
  return {
    error: {
      code,
      message,
      retryable: false,
      correlationId,
      ...(details ? { details } : {}),
    },
  };
}

export async function submitScan(input: SubmitScanInput): Promise<SubmitScanHttpOutcome> {
  if (
    !Number.isFinite(input.location.latitude) ||
    input.location.latitude < -90 ||
    input.location.latitude > 90 ||
    !Number.isFinite(input.location.longitude) ||
    input.location.longitude < -180 ||
    input.location.longitude > 180 ||
    !Number.isFinite(input.location.accuracyMeters) ||
    input.location.accuracyMeters < 0
  ) {
    throw new AppError(400, "INVALID_LOCATION", "Location coordinates and accuracy must be valid finite numbers.", false);
  }

  const payloadHash = canonicalPayloadHash({
    intentId: input.intentId,
    requestKey: input.requestKey,
    location: {
      latitude: input.location.latitude,
      longitude: input.location.longitude,
      accuracyMeters: input.location.accuracyMeters,
      capturedAtUtc: input.location.capturedAtUtc.toISOString(),
    },
  });

  // Step 1: Pre-check existing committed receipt for exact replay or KEY_REUSED
  const existingReceipt = await prisma.scanReceipt.findUnique({
    where: { actorId_requestKey: { actorId: input.actorId, requestKey: input.requestKey } },
  });
  if (existingReceipt) {
    if (existingReceipt.payloadHash !== payloadHash) {
      throw new AppError(409, "KEY_REUSED", "Request key was already used with a different payload.", false);
    }
    return {
      httpStatus: existingReceipt.httpStatus,
      body: existingReceipt.resultSnapshot,
      replayed: true,
    };
  }

  try {
    const outcome = await withTransientDbRetry(() =>
      prisma.$transaction(async (tx): Promise<SubmitScanHttpOutcome> => {
        // Step 2: Reserve receipt before acquiring attendance locks (Tech Design §4)
        const receipt = await tx.scanReceipt.create({
          data: {
            actorId: input.actorId,
            requestKey: input.requestKey,
            payloadHash,
            httpStatus: 202,
            decisionCode: "PENDING",
            resultSnapshot: {},
          },
        });

        const finalize = async (
          httpStatus: number,
          decisionCode: string,
          body: Prisma.InputJsonValue,
          consumeIntentId?: string,
        ): Promise<SubmitScanHttpOutcome> => {
          if (consumeIntentId) {
            await tx.scanIntent.update({
              where: { id: consumeIntentId },
              data: { consumedReceiptId: receipt.id },
            });
          }
          await tx.scanReceipt.update({
            where: { id: receipt.id },
            data: {
              httpStatus,
              decisionCode,
              resultSnapshot: body,
            },
          });
          return { httpStatus, body, replayed: false };
        };

        // Find the intent, then lock parent Internship first, then session if OUT
        const foundIntent = await tx.scanIntent.findUnique({
          where: { id: input.intentId },
          select: { actorId: true, internshipId: true, expectedSessionId: true },
        });
        if (!foundIntent || foundIntent.actorId !== input.actorId) {
          throw new AppError(404, "INTENT_NOT_FOUND", "Scan intent not found.", false);
        }
        await tx.$queryRaw`SELECT id FROM "internship" WHERE id = ${foundIntent.internshipId}::uuid FOR UPDATE`;
        if (foundIntent.expectedSessionId) {
          await tx.$queryRaw`SELECT id FROM "attendance_session" WHERE id = ${foundIntent.expectedSessionId}::uuid FOR UPDATE`;
        }
        // Read it again under the lock: a save that held the lock may have just used it.
        const intent = await tx.scanIntent.findUniqueOrThrow({ where: { id: input.intentId } });

        // Read DB time AFTER acquiring locks so lock wait cannot backdate attendance
        const [clockRow] = await tx.$queryRaw<{ now: Date }[]>`SELECT NOW() AS now`;
        const serverNow = clockRow?.now ?? new Date();

        const [user, internship, checkpoint] = await Promise.all([
          tx.user.findUnique({ where: { id: input.actorId }, select: { id: true, role: true, status: true } }),
          tx.internship.findUnique({ where: { id: intent.internshipId }, include: { office: true } }),
          tx.qrCheckpoint.findUnique({ where: { id: intent.checkpointId } }),
        ]);

        if (!user || user.role !== "INTERN" || user.status !== "ACTIVE" || !internship || internship.status !== "ACTIVE") {
          return finalize(
            403,
            "ACCOUNT_INACTIVE",
            makeTerminalErrorBody("ACCOUNT_INACTIVE", "Account or internship is no longer active.", input.correlationId),
            intent.consumedReceiptId ? undefined : intent.id,
          );
        }

        if (intent.consumedReceiptId) {
          return finalize(
            409,
            "INTENT_CONSUMED",
            makeTerminalErrorBody("INTENT_CONSUMED", "This scan attempt was already completed. Scan again.", input.correlationId),
          );
        }

        if (intent.expiresAtUtc <= serverNow) {
          return finalize(
            409,
            "INTENT_EXPIRED",
            makeTerminalErrorBody("INTENT_EXPIRED", "Scan attempt timed out. Scan the office QR code again.", input.correlationId),
            intent.id,
          );
        }

        if (
          !checkpoint ||
          checkpoint.officeId !== internship.officeId ||
          !checkpoint.active ||
          checkpoint.credentialVersion !== intent.credentialVersion ||
          (checkpoint.credentialExpiresAtUtc && checkpoint.credentialExpiresAtUtc <= serverNow)
        ) {
          return finalize(
            422,
            "QR_REVOKED",
            makeTerminalErrorBody("QR_REVOKED", "This QR code is no longer active.", input.correlationId),
            intent.id,
          );
        }

        if (internship.attendanceVersion !== intent.expectedAttendanceVersion) {
          return finalize(
            409,
            "STALE_STATE",
            makeTerminalErrorBody("STALE_STATE", "Your attendance state changed. Refresh and scan again.", input.correlationId),
            intent.id,
          );
        }

        const expectedSession = intent.expectedSessionId
          ? await tx.attendanceSession.findUnique({ where: { id: intent.expectedSessionId } })
          : null;

        if (
          intent.expectedSessionId &&
          (!expectedSession || expectedSession.version !== intent.expectedSessionVersion)
        ) {
          return finalize(
            409,
            "STALE_STATE",
            makeTerminalErrorBody("STALE_STATE", "Your open session changed. Refresh and scan again.", input.correlationId),
            intent.id,
          );
        }

        // Location freshness + geodesic + anti-spoofing + photo verification
        const freshness = validateLocationFreshness(input.location.capturedAtUtc, serverNow);
        const office = internship.office;
        const distanceMeters = Math.round(
          haversineDistanceMeters(
            { latitude: Number(office.latitude), longitude: Number(office.longitude) },
            { latitude: input.location.latitude, longitude: input.location.longitude },
          ),
        );
        const roundedAccuracy = Math.round(input.location.accuracyMeters);
        const deviceIdHash = input.deviceId ? hashDeviceId(input.deviceId) : undefined;

        const locationEvidence: Prisma.InputJsonObject = {
          latitude: input.location.latitude,
          longitude: input.location.longitude,
          accuracyMeters: input.location.accuracyMeters,
          capturedAtUtc: input.location.capturedAtUtc.toISOString(),
          distanceMeters,
          officeConfigVersion: office.configVersion,
          geofenceRadiusMeters: office.geofenceRadiusMeters,
          maxAccuracyMeters: office.maxAccuracyMeters,
          ...(input.photoEvidence
            ? {
                selfieDataUrl: input.photoEvidence.selfie.dataUrl,
                selfieSha256: input.photoEvidence.selfie.sha256,
                selfieCapturedAtUtc: input.photoEvidence.selfie.capturedAtUtc,
                ...(input.photoEvidence.wallPoster
                  ? {
                      wallPosterDataUrl: input.photoEvidence.wallPoster.dataUrl,
                      wallPosterSha256: input.photoEvidence.wallPoster.sha256,
                    }
                  : {}),
              }
            : {}),
          ...(deviceIdHash ? { deviceIdHash } : {}),
          ...(input.clientIp ? { clientIp: input.clientIp } : {}),
        };

        // 1. Photo evidence verification (required in production or whenever photoEvidence is supplied)
        const photoCheck = verifyScanPhotoEvidence(input.photoEvidence, {
          requirePhoto: Boolean(input.photoEvidence) || process.env.NODE_ENV === "production",
        });
        if (!photoCheck.ok) {
          await tx.attendanceScan.create({
            data: {
              internshipId: internship.id,
              checkpointId: checkpoint.id,
              sessionId: null,
              receivedAtUtc: serverNow,
              locationEvidence,
              validationStatus: "REJECTED",
              validationFlags: { code: photoCheck.code },
              receiptId: receipt.id,
              actionSnapshot: intent.actionSnapshot,
            },
            // The row holds the photos: return only the id.
            select: { id: true },
          });
          return finalize(
            422,
            photoCheck.code,
            makeTerminalErrorBody(photoCheck.code, photoCheck.message, input.correlationId),
            intent.id,
          );
        }

        // 2. GPS temporal & anti-spoofing integrity check
        // Only the location: location_evidence also holds the scan photos.
        const [prevEv] = await tx.$queryRaw<{ latitude: unknown; longitude: unknown; accuracyMeters: unknown }[]>`
          SELECT location_evidence->'latitude' AS latitude,
                 location_evidence->'longitude' AS longitude,
                 location_evidence->'accuracyMeters' AS "accuracyMeters"
          FROM attendance_scan
          WHERE internship_id = ${internship.id}::uuid
          ORDER BY received_at_utc DESC
          LIMIT 1`;
        const gpsIntegrity = evaluateGpsIntegrity({
          latitude: input.location.latitude,
          longitude: input.location.longitude,
          accuracyMeters: input.location.accuracyMeters,
          capturedAtUtc: input.location.capturedAtUtc,
          intentIssuedAtUtc: intent.issuedAtUtc,
          previousScanLocation:
            typeof prevEv?.latitude === "number" &&
            typeof prevEv?.longitude === "number" &&
            typeof prevEv?.accuracyMeters === "number"
              ? {
                  latitude: prevEv.latitude,
                  longitude: prevEv.longitude,
                  accuracyMeters: prevEv.accuracyMeters,
                }
              : null,
        });

        if (!gpsIntegrity.ok) {
          await tx.attendanceScan.create({
            data: {
              internshipId: internship.id,
              checkpointId: checkpoint.id,
              sessionId: null,
              receivedAtUtc: serverNow,
              locationEvidence,
              validationStatus: "REJECTED",
              validationFlags: { code: gpsIntegrity.code },
              receiptId: receipt.id,
              actionSnapshot: intent.actionSnapshot,
            },
            select: { id: true },
          });
          return finalize(
            422,
            gpsIntegrity.code,
            makeTerminalErrorBody(gpsIntegrity.code, gpsIntegrity.message, input.correlationId, {
              distanceMeters,
              radiusMeters: office.geofenceRadiusMeters,
              accuracyMeters: roundedAccuracy,
              maxAccuracyMeters: office.maxAccuracyMeters,
            }),
            intent.id,
          );
        }

        if (!freshness.ok) {
          await tx.attendanceScan.create({
            data: {
              internshipId: internship.id,
              checkpointId: checkpoint.id,
              sessionId: null,
              receivedAtUtc: serverNow,
              locationEvidence,
              validationStatus: "REJECTED",
              validationFlags: { code: "LOCATION_STALE" },
              receiptId: receipt.id,
              actionSnapshot: intent.actionSnapshot,
            },
            select: { id: true },
          });
          return finalize(
            422,
            "LOCATION_STALE",
            makeTerminalErrorBody("LOCATION_UNCERTAIN", "Location sample was stale. Try scanning again.", input.correlationId, {
              distanceMeters,
              radiusMeters: office.geofenceRadiusMeters,
              accuracyMeters: roundedAccuracy,
              maxAccuracyMeters: office.maxAccuracyMeters,
            }),
            intent.id,
          );
        }

        const locationDecision = evaluateLocation({
          distanceMeters,
          accuracyMeters: input.location.accuracyMeters,
          geofenceRadiusMeters: office.geofenceRadiusMeters,
          maxAccuracyMeters: office.maxAccuracyMeters,
        });

        if (locationDecision !== "ACCEPT") {
          const isOutside = locationDecision === "OUTSIDE";
          const code = isOutside ? "OUTSIDE_GEOFENCE" : "LOCATION_UNCERTAIN";
          await tx.attendanceScan.create({
            data: {
              internshipId: internship.id,
              checkpointId: checkpoint.id,
              sessionId: null,
              receivedAtUtc: serverNow,
              locationEvidence,
              validationStatus: isOutside ? "REJECTED" : "UNCERTAIN",
              validationFlags: { code, locationDecision },
              receiptId: receipt.id,
              actionSnapshot: intent.actionSnapshot,
            },
            select: { id: true },
          });
          return finalize(
            422,
            code,
            makeTerminalErrorBody(
              code,
              isOutside
                ? "Your phone appears to be outside the office area."
                : "Location accuracy is not precise enough to confirm you are inside the office.",
              input.correlationId,
              {
                distanceMeters,
                radiusMeters: office.geofenceRadiusMeters,
                accuracyMeters: roundedAccuracy,
                maxAccuracyMeters: office.maxAccuracyMeters,
              },
            ),
            intent.id,
          );
        }

        // Accepted scan! Apply session transition atomically
        const todayIso = officeDateIso(serverNow, office.timezone);
        const todayDate = new Date(`${todayIso}T00:00:00Z`);
        let sessionId: string;
        let sessionVersion: number;
        let crossMidnight = false;

        if (intent.actionSnapshot === "TIME_IN") {
          // Checked again here: the internship can end between the scan and the save (midnight).
          const gate = internshipDateGate(todayIso, internship.startDate, internship.endDate);
          if (gate !== "OK") {
            const code = gate === "NOT_STARTED" ? "INTERNSHIP_NOT_STARTED" : "INTERNSHIP_ENDED";
            return finalize(
              409,
              code,
              makeTerminalErrorBody(
                code,
                gate === "NOT_STARTED" ? "Your internship has not started yet." : "Your internship has ended.",
                input.correlationId,
              ),
              intent.id,
            );
          }

          // Pin day policy from existing session on todayIso or latest effective published policy
          const existingDaySession = await tx.attendanceSession.findFirst({
            where: { internshipId: internship.id, attendanceDate: todayDate },
            orderBy: { createdAt: "asc" },
            select: { policyVersionId: true },
          });
          const policyVersionId =
            existingDaySession?.policyVersionId ??
            (
              await tx.attendancePolicyVersion.findFirst({
                where: {
                  officeId: office.id,
                  status: "PUBLISHED",
                  effectiveFromUtc: { lte: serverNow },
                },
                orderBy: { version: "desc" },
                select: { id: true },
              })
            )?.id;

          if (!policyVersionId) {
            return finalize(
              422,
              "POLICY_NOT_CONFIGURED",
              makeTerminalErrorBody("POLICY_NOT_CONFIGURED", "Office attendance policy is not configured.", input.correlationId),
              intent.id,
            );
          }

          const createdSession = await tx.attendanceSession.create({
            data: {
              internshipId: internship.id,
              policyVersionId,
              attendanceDate: todayDate,
              effectiveTimeInUtc: serverNow,
              status: "OPEN",
              version: 1,
              timezoneSnapshot: office.timezone,
              departmentIdSnapshot: internship.departmentId,
            },
          });
          sessionId = createdSession.id;
          sessionVersion = createdSession.version;
        } else {
          if (!expectedSession) {
            return finalize(
              409,
              "NO_OPEN_SESSION",
              makeTerminalErrorBody("NO_OPEN_SESSION", "No open session to close.", input.correlationId),
              intent.id,
            );
          }
          // The database forbids overlapping records; answer clearly instead of failing on it.
          const overlapping = await tx.attendanceSession.findFirst({
            where: {
              internshipId: internship.id,
              id: { not: expectedSession.id },
              status: { not: "VOID" },
              effectiveTimeInUtc: { lt: serverNow },
              effectiveTimeOutUtc: { gt: expectedSession.effectiveTimeInUtc ?? serverNow },
            },
            select: { id: true },
          });
          if (overlapping) {
            return finalize(
              409,
              "SESSION_OVERLAP",
              makeTerminalErrorBody("SESSION_OVERLAP", "This overlaps another attendance record.", input.correlationId),
              intent.id,
            );
          }

          const sessionDateIso = dateToIso(expectedSession.attendanceDate);
          crossMidnight = sessionDateIso !== todayIso;
          const updatedSession = await tx.attendanceSession.update({
            where: { id: expectedSession.id },
            data: {
              effectiveTimeOutUtc: serverNow,
              status: crossMidnight ? "REVIEW" : "COMPLETE",
              version: { increment: 1 },
            },
          });
          sessionId = updatedSession.id;
          sessionVersion = updatedSession.version;
        }

        // 3. Shared-device buddy-punching detection across interns within the last 12 hours
        let sharedDeviceWarning = false;
        let sharedWithInternName: string | undefined;
        if (deviceIdHash) {
          // Match the device in the database so no photo data is loaded here.
          const recentDeviceScans = await tx.attendanceScan.findMany({
            where: {
              receivedAtUtc: { gte: new Date(serverNow.getTime() - 12 * 60 * 60 * 1000) },
              internship: { internUserId: { not: input.actorId } },
              locationEvidence: { path: ["deviceIdHash"], equals: deviceIdHash },
            },
            select: {
              receivedAtUtc: true,
              internship: { select: { intern: { select: { id: true, name: true } } } },
            },
            orderBy: { receivedAtUtc: "desc" },
            take: 1,
          });
          const buddyPunch = detectSharedDeviceBuddyPunch({
            currentInternUserId: input.actorId,
            deviceIdHash,
            nowUtc: serverNow,
            recentDeviceScans: recentDeviceScans.map((s) => ({
              internUserId: s.internship.intern.id,
              internName: s.internship.intern.name,
              receivedAtUtc: s.receivedAtUtc,
            })),
          });
          if (buddyPunch.flagged) {
            sharedDeviceWarning = true;
            sharedWithInternName = buddyPunch.sharedWithInternName;
          }
        }

        // 4. Office Wi-Fi: saved either way, flagged for HR when the address is elsewhere.
        const offNetwork = isOnOfficeNetwork(input.clientIp, office.allowedNetworks) === false;

        // 5. Refused tries earlier this office day, since the last accepted scan.
        const lastAccepted = await tx.attendanceScan.findFirst({
          where: { internshipId: internship.id, validationStatus: "ACCEPTED" },
          orderBy: { receivedAtUtc: "desc" },
          select: { receivedAtUtc: true },
        });
        const dayAgo = new Date(serverNow.getTime() - 24 * 60 * 60 * 1000);
        const triesFrom = lastAccepted && lastAccepted.receivedAtUtc > dayAgo ? lastAccepted.receivedAtUtc : dayAgo;
        const refusedTries = (
          await tx.attendanceScan.findMany({
            where: {
              internshipId: internship.id,
              validationStatus: { in: ["REJECTED", "UNCERTAIN"] },
              receivedAtUtc: { gt: triesFrom },
            },
            select: { receivedAtUtc: true },
          })
        ).filter((s) => officeDateIso(s.receivedAtUtc, office.timezone) === todayIso).length;

        const needsHrCheck =
          offNetwork || refusedTries > 0 || sharedDeviceWarning || gpsIntegrity.warnings.length > 0;
        const validationFlags: Prisma.InputJsonObject = {
          ...(crossMidnight ? { crossMidnight: true } : {}),
          ...(input.photoEvidence ? { photoVerified: true } : {}),
          ...(gpsIntegrity.warnings.length > 0 ? { gpsWarnings: gpsIntegrity.warnings } : {}),
          ...(sharedDeviceWarning
            ? {
                sharedDeviceWarning: true,
                ...(sharedWithInternName ? { sharedWithInternName } : {}),
              }
            : {}),
          ...(offNetwork ? { offNetwork: true } : {}),
          ...(refusedTries > 0 ? { triesBeforeSuccess: refusedTries } : {}),
          ...(needsHrCheck ? { needsHrCheck: true } : {}),
        };

        await tx.attendanceScan.create({
          data: {
            internshipId: internship.id,
            checkpointId: checkpoint.id,
            sessionId,
            receivedAtUtc: serverNow,
            locationEvidence,
            validationStatus: "ACCEPTED",
            validationFlags,
            receiptId: receipt.id,
            actionSnapshot: intent.actionSnapshot,
          },
          select: { id: true },
        });

        const updatedInternship = await tx.internship.update({
          where: { id: internship.id },
          data: { attendanceVersion: { increment: 1 } },
          select: { attendanceVersion: true },
        });

        const checkpointLabel = formatCheckpointLabel(checkpoint.name, checkpoint.action);
        const resultPayload: SubmitScanReceiptPayload = {
          receiptId: receipt.id,
          decision: "ACCEPTED",
          action: intent.actionSnapshot,
          checkpointName: checkpointLabel,
          sessionId,
          receivedAtUtc: serverNow.toISOString(),
          sessionVersion,
          attendanceVersion: updatedInternship.attendanceVersion,
        };

        await recordAuditEvent(tx, {
          actorId: input.actorId,
          action: crossMidnight ? "attendance.session_held_overnight" : "attendance.scan_accepted",
          resourceType: "attendance_session",
          resourceId: sessionId,
          afterValues: {
            action: intent.actionSnapshot,
            sessionVersion,
            attendanceVersion: updatedInternship.attendanceVersion,
            crossMidnight,
            summary: `${intent.actionSnapshot === "TIME_IN" ? "Time in" : "Time out"} saved${crossMidnight ? " (held for overnight review)" : ""}`,
          },
          correlationId: input.correlationId,
        });

        return finalize(201, "ACCEPTED", resultPayload as unknown as Prisma.InputJsonValue, intent.id);
      // Photos make these writes heavier than Prisma's 5 s default allows for safely.
      }, { timeout: 15_000 }),
    );
    // A saved scan can finish a session, which changes credited hours.
    if (outcome.httpStatus === 201) invalidateHoursCache();
    return outcome;
  } catch (error) {
    // Handle concurrent race on unique (actorId, requestKey) by replaying the committed receipt
    if (getDbErrorCode(error) === "P2002") {
      const winner = await prisma.scanReceipt.findUnique({
        where: { actorId_requestKey: { actorId: input.actorId, requestKey: input.requestKey } },
      });
      if (winner) {
        if (winner.payloadHash !== payloadHash) {
          throw new AppError(409, "KEY_REUSED", "Request key was already used with a different payload.", false);
        }
        return {
          httpStatus: winner.httpStatus,
          body: winner.resultSnapshot,
          replayed: true,
        };
      }
    }
    throw error;
  }
}

export async function getScanReceipt(
  actorId: string,
  requestKey: string,
): Promise<{ readonly httpStatus: number; readonly result: unknown } | null> {
  const receipt = await prisma.scanReceipt.findUnique({
    where: { actorId_requestKey: { actorId, requestKey } },
  });
  if (!receipt || receipt.decisionCode === "PENDING") return null;
  return {
    httpStatus: receipt.httpStatus,
    result: receipt.resultSnapshot,
  };
}

export async function getMeSummary(actor: ActiveInternActor): Promise<TodaySummary> {
  const timeZone = actor.internship.timeZone;
  const todayIso = officeDateIso(new Date(), timeZone);

  const [sessions, pendingCorrections] = await Promise.all([
    prisma.attendanceSession.findMany({
      where: { internshipId: actor.internship.id },
      include: { policyVersion: true },
      orderBy: [{ attendanceDate: "asc" }, { effectiveTimeInUtc: "asc" }],
    }),
    prisma.correctionRequest.count({
      where: { internshipId: actor.internship.id, status: { in: ["PENDING", "NEEDS_INFO"] } },
    }),
  ]);

  const credits = aggregateDayCredits(
    sessions.map((s) => ({
      attendanceDateIso: dateToIso(s.attendanceDate),
      status: s.status,
      effectiveTimeInUtc: s.effectiveTimeInUtc,
      effectiveTimeOutUtc: s.effectiveTimeOutUtc,
      timezoneSnapshot: s.timezoneSnapshot,
      policyVersion: s.policyVersion,
    })),
    actor.internship.requiredMinutes,
  );

  const todaySessions = sessions.filter((s) => dateToIso(s.attendanceDate) === todayIso);
  const lastToday = todaySessions.at(-1);

  return {
    sessionStart: lastToday?.effectiveTimeInUtc
      ? formatClock(lastToday.effectiveTimeInUtc, timeZone)
      : undefined,
    sessionEnd: lastToday?.effectiveTimeOutUtc
      ? formatClock(lastToday.effectiveTimeOutUtc, timeZone)
      : undefined,
    creditedTodayMinutes: credits.byDate.get(todayIso)?.creditedMinutes ?? 0,
    creditedTotalMinutes: credits.totalCreditedMinutes,
    requiredMinutes: actor.internship.requiredMinutes,
    pendingCorrections,
  };
}

export async function getMeAttendance(
  actor: ActiveInternActor,
  filters: { readonly from?: string; readonly to?: string; readonly cursor?: string; readonly limit?: number },
) {
  const limit = pageLimit(filters.limit);
  const where: Prisma.AttendanceSessionWhereInput = {
    internshipId: actor.internship.id,
    ...(filters.from || filters.to
      ? {
          attendanceDate: {
            ...(filters.from ? { gte: new Date(`${filters.from}T00:00:00Z`) } : {}),
            ...(filters.to ? { lte: new Date(`${filters.to}T00:00:00Z`) } : {}),
          },
        }
      : {}),
  };

  const rows = await prisma.attendanceSession.findMany({
    where,
    include: { policyVersion: true },
    orderBy: [{ attendanceDate: "desc" }, { effectiveTimeInUtc: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const credits = aggregateDayCredits(
    page.map((s) => ({
      attendanceDateIso: dateToIso(s.attendanceDate),
      status: s.status,
      effectiveTimeInUtc: s.effectiveTimeInUtc,
      effectiveTimeOutUtc: s.effectiveTimeOutUtc,
      timezoneSnapshot: s.timezoneSnapshot,
      policyVersion: s.policyVersion,
    })),
    actor.internship.requiredMinutes,
  );

  return {
    items: page.map((s) => {
      const dateIso = dateToIso(s.attendanceDate);
      return {
        id: s.id,
        attendanceDate: dateIso,
        effectiveTimeInUtc: s.effectiveTimeInUtc?.toISOString() ?? null,
        effectiveTimeOutUtc: s.effectiveTimeOutUtc?.toISOString() ?? null,
        status: s.status,
        version: s.version,
        timezone: s.timezoneSnapshot,
        policyVersion: s.policyVersion.version,
        creditedDayMinutes: credits.byDate.get(dateIso)?.creditedMinutes ?? 0,
      };
    }),
    nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function getScanContextData(actor: ActiveInternActor): Promise<ScanContext> {
  const timeZone = actor.internship.timeZone;
  const todayIso = officeDateIso(new Date(), timeZone);
  const [openSession, scannedToday] = await Promise.all([
    prisma.attendanceSession.findFirst({
      where: {
        internshipId: actor.internship.id,
        effectiveTimeInUtc: { not: null },
        effectiveTimeOutUtc: null,
        status: { in: ["OPEN", "REVIEW"] },
      },
      orderBy: { effectiveTimeInUtc: "desc" },
    }),
    // Same test as Home: any session today with a Time in.
    prisma.attendanceSession.count({
      where: {
        internshipId: actor.internship.id,
        attendanceDate: new Date(`${todayIso}T00:00:00Z`),
        effectiveTimeInUtc: { not: null },
      },
    }),
  ]);

  return {
    internName: actor.name,
    initials: initialsOf(actor.name),
    department: actor.internship.departmentName,
    todayIso,
    timeZone,
    openSince: openSession?.effectiveTimeInUtc
      ? formatClock(openSession.effectiveTimeInUtc, timeZone)
      : null,
    scannedToday: scannedToday > 0,
  };
}

export async function getInternHomeData(actor: ActiveInternActor): Promise<InternHomeVM> {
  const timeZone = actor.internship.timeZone;
  const now = new Date();
  const todayIso = officeDateIso(now, timeZone);
  const nowClock = formatClock(now, timeZone);

  const [workdayList, holidayMap, sessions, openCorr, latestPolicy] = await Promise.all([
    getOfficeWorkdays(actor.internship.officeId),
    getOfficeHolidayMap(actor.internship.officeId),
    prisma.attendanceSession.findMany({
      where: { internshipId: actor.internship.id },
      include: { policyVersion: true },
      orderBy: [{ attendanceDate: "asc" }, { effectiveTimeInUtc: "asc" }],
    }),
    prisma.correctionRequest.findFirst({
      where: { internshipId: actor.internship.id, status: { in: ["PENDING", "NEEDS_INFO"] } },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.attendancePolicyVersion.findFirst({
      where: policyInEffectWhere(now, actor.internship.officeId),
      orderBy: POLICY_IN_EFFECT_ORDER,
    }),
  ]);
  const holidayDates = new Set(holidayMap.keys());
  const todayHolidayRow = holidayMap.get(todayIso);

  const credits = aggregateDayCredits(
    sessions.map((s) => ({
      attendanceDateIso: dateToIso(s.attendanceDate),
      status: s.status,
      effectiveTimeInUtc: s.effectiveTimeInUtc,
      effectiveTimeOutUtc: s.effectiveTimeOutUtc,
      timezoneSnapshot: s.timezoneSnapshot,
      policyVersion: s.policyVersion,
    })),
    actor.internship.requiredMinutes,
  );

  const todaySessions = sessions.filter((s) => dateToIso(s.attendanceDate) === todayIso);
  const openSession = sessions.find(
    (s) => s.effectiveTimeInUtc && !s.effectiveTimeOutUtc && (s.status === "OPEN" || s.status === "REVIEW"),
  );
  const rules = latestPolicy ? policyToUiRules(latestPolicy) : null;

  return {
    identity: {
      name: actor.name,
      initials: initialsOf(actor.name),
      department: actor.internship.departmentName,
      timeZone,
    },
    todayIso,
    nowClock,
    today: {
      openSince: openSession?.effectiveTimeInUtc
        ? formatClock(openSession.effectiveTimeInUtc, timeZone)
        : null,
      sessions: todaySessions
        .filter((s) => s.effectiveTimeInUtc)
        .map((s) => ({
          start: formatClock(s.effectiveTimeInUtc!, s.timezoneSnapshot),
          end: s.effectiveTimeOutUtc ? formatClock(s.effectiveTimeOutUtc, s.timezoneSnapshot) : null,
        })),
    },
    schedule: rules ? { start: rules.start, end: rules.end } : { start: "08:00", end: "19:00" },
    hours: {
      creditedMinutes: credits.totalCreditedMinutes,
      requiredMinutes: actor.internship.requiredMinutes,
      endDateIso: actor.internship.endDate ? dateToIso(actor.internship.endDate) : null,
      workdaysLeft:
        actor.internship.endDate && dateToIso(actor.internship.endDate) >= todayIso
          ? workdaysBetween(todayIso, dateToIso(actor.internship.endDate), workdayList, holidayDates)
          : 0,
    },
    openCorrection: openCorr
      ? {
          id: openCorr.id,
          dateIso: dateToIso(openCorr.attendanceDate),
          status: openCorr.status,
          activity:
            openCorr.status === "NEEDS_INFO"
              ? "HR asked for details"
              : `Sent ${formatShortDate(officeDateIso(openCorr.submittedAtUtc, timeZone))}`,
        }
      : null,
    todayHoliday: todayHolidayRow
      ? { date: todayHolidayRow.date, name: todayHolidayRow.name, type: todayHolidayRow.type }
      : null,
  };
}

export async function getInternHistoryData(
  actor: ActiveInternActor,
  monthIso: string,
): Promise<InternHistoryVM> {
  const timeZone = actor.internship.timeZone;
  const todayIso = officeDateIso(new Date(), timeZone);
  const [year, month] = monthIso.split("-").map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const fromIso = `${monthIso}-01`;
  const toIso = `${monthIso}-${String(lastDay).padStart(2, "0")}`;

  const [workdayList, holidayMap, sessions, corrections] = await Promise.all([
    getOfficeWorkdays(actor.internship.officeId),
    getOfficeHolidayMap(actor.internship.officeId),
    prisma.attendanceSession.findMany({
      where: {
        internshipId: actor.internship.id,
        attendanceDate: {
          gte: new Date(`${fromIso}T00:00:00Z`),
          lte: new Date(`${toIso}T00:00:00Z`),
        },
      },
      include: { policyVersion: true, revisions: { take: 1 } },
      orderBy: [{ attendanceDate: "desc" }, { effectiveTimeInUtc: "asc" }],
    }),
    prisma.correctionRequest.findMany({
      where: {
        internshipId: actor.internship.id,
        attendanceDate: {
          gte: new Date(`${fromIso}T00:00:00Z`),
          lte: new Date(`${toIso}T00:00:00Z`),
        },
        status: { not: "SUPERSEDED" },
      },
      orderBy: { submittedAtUtc: "desc" },
    }),
  ]);
  const holidayDates = new Set(holidayMap.keys());

  const credits = aggregateDayCredits(
    sessions.map((s) => ({
      attendanceDateIso: dateToIso(s.attendanceDate),
      status: s.status,
      effectiveTimeInUtc: s.effectiveTimeInUtc,
      effectiveTimeOutUtc: s.effectiveTimeOutUtc,
      timezoneSnapshot: s.timezoneSnapshot,
      policyVersion: s.policyVersion,
    })),
    actor.internship.requiredMinutes,
  );

  const byDate = new Map<string, typeof sessions>();
  for (const s of sessions) {
    const iso = dateToIso(s.attendanceDate);
    const list = byDate.get(iso);
    if (list) list.push(s);
    else byDate.set(iso, [s]);
  }
  const corrByDate = new Map<string, (typeof corrections)[number]>();
  for (const c of corrections) {
    const iso = dateToIso(c.attendanceDate);
    if (!corrByDate.has(iso)) corrByDate.set(iso, c);
  }

  // Past workdays with no record are listed so a correction can be filed;
  // office holidays on scheduled workdays are listed as holiday rows instead.
  const startIso = dateToIso(actor.internship.startDate);
  const endIso = actor.internship.endDate ? dateToIso(actor.internship.endDate) : null;
  const unrecorded: string[] = [];
  for (let date = new Date(`${fromIso}T00:00:00Z`); date.getUTCMonth() === month - 1; date.setUTCDate(date.getUTCDate() + 1)) {
    const iso = dateToIso(date);
    if (iso < startIso || iso > todayIso || (endIso && iso > endIso)) continue;
    if (holidayMap.has(iso)) {
      if (!isWeekend(iso, workdayList)) unrecorded.push(iso);
      continue;
    }
    if (iso < todayIso && isWorkday(iso, workdayList, holidayDates)) unrecorded.push(iso);
  }

  const allDateKeys = Array.from(new Set([...byDate.keys(), ...corrByDate.keys(), ...unrecorded])).sort((a, b) =>
    b.localeCompare(a),
  );

  const days: HistoryDayVM[] = allDateKeys.map((iso) => {
    const daySessions = byDate.get(iso) ?? [];
    const corr = corrByDate.get(iso);
    const holiday = holidayMap.get(iso);

    if (daySessions.length === 0 && !corr && holiday) {
      return {
        dateIso: iso,
        sessions: [],
        creditedMinutes: null,
        kind: "holiday",
        holidayName: holiday.name,
        holidayType: holiday.type,
      };
    }

    const hasOpen = daySessions.some((s) => s.status === "OPEN");
    const hasReview = daySessions.some((s) => s.status === "REVIEW");
    const hasComplete = daySessions.some((s) => s.status === "COMPLETE");
    const corrected = daySessions.some((s) => s.revisions.length > 0);
    const dayCredit = credits.byDate.get(iso);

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
      corrected,
      correction: corr ? { id: corr.id, status: corr.status } : undefined,
      ...(holiday ? { holidayName: holiday.name, holidayType: holiday.type } : {}),
    };
  });

  const workdays = workdaysSoFar(fromIso, toIso, todayIso, workdayList, { startIso, endIso }, holidayDates);

  return {
    identity: {
      name: actor.name,
      initials: initialsOf(actor.name),
      department: actor.internship.departmentName,
      timeZone,
    },
    monthIso,
    creditedMinutes: credits.totalCreditedMinutes,
    daysWithHours: days.filter((d) => (d.creditedMinutes ?? 0) > 0).length,
    workdays,
    days,
    canGoNext: monthIso < todayIso.slice(0, 7),
  };
}

/** Needs you lists this many items, oldest first. */
const NEEDS_YOU_SHOWN = 6;

export async function getHrTodayOverview(): Promise<HrOverviewVM> {
  // Cached office data (60 s): time zone and the policy's workdays, usually no query.
  const office = await getCachedOfficeMetadata();
  const timeZone = office?.timezone ?? "Asia/Manila";
  const workdayList = office?.workdays ?? (await getOfficeWorkdays(office?.id));
  const now = new Date();
  const todayIso = officeDateIso(now, timeZone);
  const nowClock = formatClock(now, timeZone);
  const nowIso = now.toISOString();

  // Each list is one query with joins: Neon is slow per query, not per row.
  const activeInternshipsQuery = prisma.$queryRaw<
    {
      id: string;
      requiredMinutes: number;
      startDate: Date;
      endDate: Date | null;
      internId: string;
      internName: string;
      departmentName: string;
    }[]
  >`
    SELECT i.id, i.required_minutes AS "requiredMinutes", i.start_date AS "startDate", i.end_date AS "endDate",
           u.id AS "internId", u.name AS "internName", d.name AS "departmentName"
    FROM internship i
    JOIN "user" u ON u.id = i.intern_user_id
    JOIN department d ON d.id = i.department_id
    WHERE i.status = 'ACTIVE' AND u.status = 'ACTIVE'`;

  const [
    activeInternships,
    creditedMinutes,
    todaySessions,
    missingClockOuts,
    waitingOnHr,
    pendingCorrections,
    heldSessions,
    todayScans,
    flaggedScanItems,
    holidayMap,
  ] = await Promise.all([
    activeInternshipsQuery,
    // Cached totals, keyed by the internships asked for.
    activeInternshipsQuery.then((rows) => getCreditedMinutesByInternship(rows.map((row) => row.id))),
    prisma.$queryRaw<
      {
        status: AttendanceSessionStatus;
        effectiveTimeInUtc: Date | null;
        effectiveTimeOutUtc: Date | null;
        timezoneSnapshot: string;
        internId: string;
        internName: string;
        departmentName: string;
      }[]
    >`
      SELECT s.status::text AS status, s.effective_time_in_utc AS "effectiveTimeInUtc",
             s.effective_time_out_utc AS "effectiveTimeOutUtc", s.timezone_snapshot AS "timezoneSnapshot",
             u.id AS "internId", u.name AS "internName", d.name AS "departmentName"
      FROM attendance_session s
      JOIN internship i ON i.id = s.internship_id
      JOIN "user" u ON u.id = i.intern_user_id
      JOIN department d ON d.id = i.department_id
      WHERE s.attendance_date = ${todayIso}::date
      ORDER BY s.updated_at DESC`,
    prisma.attendanceSession.count({
      where: {
        attendanceDate: { lt: new Date(`${todayIso}T00:00:00Z`) },
        effectiveTimeInUtc: { not: null },
        effectiveTimeOutUtc: null,
        status: { in: ["OPEN", "REVIEW"] },
      },
    }),
    // The same count as the Reviews badge; the page frame shares it within one render.
    countWaitingOnHr(),
    // Only the oldest few of each kind can make the list.
    prisma.$queryRaw<
      {
        id: string;
        sessionId: string | null;
        attendanceDate: Date;
        proposedTimeInUtc: Date | null;
        proposedTimeOutUtc: Date | null;
        submittedAtUtc: Date;
        internName: string;
        jevRead: boolean;
      }[]
    >`
      SELECT c.id, c.session_id AS "sessionId", c.attendance_date AS "attendanceDate",
             c.proposed_time_in_utc AS "proposedTimeInUtc", c.proposed_time_out_utc AS "proposedTimeOutUtc",
             c.submitted_at_utc AS "submittedAtUtc", u.name AS "internName",
             EXISTS (
               SELECT 1 FROM jev_assessment a WHERE a.correction_request_id = c.id AND a.run_status = 'SUCCEEDED'
             ) AS "jevRead"
      FROM correction_request c
      JOIN internship i ON i.id = c.internship_id
      JOIN "user" u ON u.id = i.intern_user_id
      WHERE c.status = 'PENDING'
      ORDER BY c.submitted_at_utc ASC, c.id ASC
      LIMIT ${NEEDS_YOU_SHOWN}`,
    // Oldest by the age shown (whole days since last change), then by date, as the full list was ordered.
    prisma.$queryRaw<{ id: string; attendanceDate: Date; updatedAt: Date; internName: string }[]>`
      SELECT s.id, s.attendance_date AS "attendanceDate", s.updated_at AS "updatedAt", u.name AS "internName"
      FROM attendance_session s
      JOIN internship i ON i.id = s.internship_id
      JOIN "user" u ON u.id = i.intern_user_id
      WHERE s.status = 'REVIEW'
      ORDER BY GREATEST(0, FLOOR(EXTRACT(EPOCH FROM ((${nowIso}::timestamptz AT TIME ZONE 'UTC') - s.updated_at)) / 86400)) DESC,
               s.attendance_date ASC, s.id ASC
      LIMIT ${NEEDS_YOU_SHOWN}`,
    prisma.attendanceScan.count({
      where: {
        receivedAtUtc: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      },
    }),
    listFlaggedScanItems(timeZone, now, NEEDS_YOU_SHOWN),
    office?.id ? getOfficeHolidayMap(office.id) : Promise.resolve(new Map<string, CachedHoliday>()),
  ]);
  const holidayDates = new Set(holidayMap.keys());
  const todayHolidayRow = holidayMap.get(todayIso);

  const needsYou: NeedsYouItemVM[] = [
    ...pendingCorrections.map((c): NeedsYouItemVM => {
      const ageDays = Math.max(0, Math.floor((now.getTime() - c.submittedAtUtc.getTime()) / (24 * 60 * 60 * 1000)));
      const ageWorkdays = workdaysBetween(officeDateIso(c.submittedAtUtc, timeZone), todayIso, workdayList, holidayDates);
      const dateIso = dateToIso(c.attendanceDate);
      return {
        id: c.id,
        href: `/hr/reviews/${c.id}`,
        internName: c.internName,
        subject: c.sessionId ? "correction" : "missing-day",
        dateIso,
        detail: hrProposalLabel({
          timeIn: c.proposedTimeInUtc ? formatClock(c.proposedTimeInUtc, timeZone) : undefined,
          timeOut: c.proposedTimeOutUtc ? formatClock(c.proposedTimeOutUtc, timeZone) : undefined,
        }),
        jevRead: c.jevRead,
        status: { type: "correction", value: "PENDING", ageWorkdays },
        ageDays,
      };
    }),
    ...heldSessions.map((s): NeedsYouItemVM => {
      const dateIso = dateToIso(s.attendanceDate);
      const ageDays = Math.max(0, Math.floor((now.getTime() - s.updatedAt.getTime()) / (24 * 60 * 60 * 1000)));
      return {
        id: s.id,
        href: `/hr/attendance?session=${encodeURIComponent(s.id)}#session-detail`,
        internName: s.internName,
        subject: "session",
        dateIso,
        detail: "Held for review (overnight or incomplete)",
        jevRead: false,
        status: { type: "session", value: "REVIEW" },
        ageDays,
      };
    }),
    ...flaggedScanItems,
  ].sort((a, b) => b.ageDays - a.ageDays);

  const officeToday: OfficeTodayItemVM[] = todaySessions.slice(0, 8).map((s) => ({
    internId: s.internId,
    name: s.internName,
    department: s.departmentName,
    status: { type: "session", value: s.status },
    time:
      s.status === "OPEN" && s.effectiveTimeInUtc
        ? formatClock(s.effectiveTimeInUtc, s.timezoneSnapshot)
        : s.effectiveTimeOutUtc
          ? formatClock(s.effectiveTimeOutUtc, s.timezoneSnapshot)
          : s.effectiveTimeInUtc
            ? formatClock(s.effectiveTimeInUtc, s.timezoneSnapshot)
            : "—",
  }));

  const hoursRows: HoursRowVM[] = activeInternships.map((internship) => {
    const credited = creditedMinutes[internship.id] ?? 0;
    // No end date: no end date shown and no pace (it used to fall back to today).
    const endIso = internship.endDate ? dateToIso(internship.endDate) : null;

    return {
      internId: internship.internId,
      name: internship.internName,
      department: internship.departmentName,
      creditedMinutes: credited,
      requiredMinutes: internship.requiredMinutes,
      endDateIso: endIso,
      paceDeltaMinutes: paceDeltaMinutes({
        creditedMinutes: credited,
        requiredMinutes: internship.requiredMinutes,
        startIso: dateToIso(internship.startDate),
        endIso,
        todayIso,
        workdays: workdayList,
        holidayDates,
      }),
    };
  });

  const inOffice = todaySessions.filter((s) => s.status === "OPEN").length;
  const completedToday = todaySessions.filter((s) => s.status === "COMPLETE").length;

  return {
    todayIso,
    updatedAt: nowClock,
    kpis: {
      inOffice,
      activeInterns: activeInternships.length,
      completedToday,
      missingClockOut: missingClockOuts,
      waitingOnHr,
      oldestWaitingDays: needsYou[0]?.ageDays ?? null,
    },
    needsYou: needsYou.slice(0, NEEDS_YOU_SHOWN),
    officeToday,
    scansToday: todayScans,
    behindPace: behindPaceRows(hoursRows),
    finishingSoon: finishingSoonRows(hoursRows),
    todayHoliday: todayHolidayRow
      ? { date: todayHolidayRow.date, name: todayHolidayRow.name, type: todayHolidayRow.type }
      : null,
  };
}

export async function listSessionsByDay(filters: {
  readonly query?: string;
  readonly internId?: string;
  readonly department?: string | null;
  readonly status?: AttendanceStatusFilter;
  readonly session?: string;
  readonly from?: string;
  readonly to?: string;
}): Promise<AttendanceVM & { readonly timeZone: string; readonly from?: string; readonly to?: string }> {
  const [office, departments] = await Promise.all([
    getCachedOfficeMetadata(),
    getCachedDepartments(),
  ]);

  const timeZone = office?.timezone ?? "Asia/Manila";
  const now = new Date();
  const todayIso = officeDateIso(now, timeZone);
  const nowClock = formatClock(now, timeZone);

  const defaultFromDate = new Date(`${todayIso}T12:00:00Z`);
  defaultFromDate.setUTCDate(defaultFromDate.getUTCDate() - 13);
  const fromIso = filters.from && /^\d{4}-\d{2}-\d{2}$/.test(filters.from) ? filters.from : defaultFromDate.toISOString().slice(0, 10);
  const toIso = filters.to && /^\d{4}-\d{2}-\d{2}$/.test(filters.to) ? filters.to : todayIso;

  const departmentNames = departments.map((d) => d.name);
  const department = filters.department && departmentNames.includes(filters.department) ? filters.department : null;
  const validStatuses: AttendanceStatusFilter[] = ["all", "open", "complete", "review", "rejected"];
  const status = filters.status && validStatuses.includes(filters.status) ? filters.status : "all";
  const query = (filters.query ?? "").trim();
  const needle = query.toLowerCase();

  const departmentById = new Map(departments.map((d) => [d.id, d.name]));
  const workdayList = office?.workdays ?? (await getOfficeWorkdays(office?.id));

  // Phase 1 (Projection-Only List Query): count scans via _count without pulling
  // megabytes of locationEvidence Base64 photo blobs or revisions for unselected rows.
  const [sessions, holidayMap] = await Promise.all([
    prisma.attendanceSession.findMany({
      where: {
        attendanceDate: {
          gte: new Date(`${fromIso}T00:00:00Z`),
          lte: new Date(`${toIso}T00:00:00Z`),
        },
        ...(filters.internId ? { internship: { internUserId: filters.internId } } : {}),
      },
      include: {
        policyVersion: true,
        internship: { include: { intern: { select: { id: true, name: true } } } },
        _count: { select: { scans: true } },
        corrections: { where: { status: { in: ["PENDING", "NEEDS_INFO"] } }, orderBy: { submittedAtUtc: "desc" }, take: 1 },
      },
      orderBy: [{ attendanceDate: "desc" }, { effectiveTimeInUtc: "asc" }],
    }),
    office?.id ? getOfficeHolidayMap(office.id) : Promise.resolve(new Map<string, CachedHoliday>()),
  ]);
  const holidayDates = new Set(holidayMap.keys());

  // Group by attendanceDate -> internshipId
  const dayMap = new Map<string, Map<string, typeof sessions>>();
  for (const s of sessions) {
    const dateIso = dateToIso(s.attendanceDate);
    let internMap = dayMap.get(dateIso);
    if (!internMap) {
      internMap = new Map();
      dayMap.set(dateIso, internMap);
    }
    const list = internMap.get(s.internshipId);
    if (list) list.push(s);
    else internMap.set(s.internshipId, [s]);
  }

  let selectedTarget: {
    rowId: string;
    dateIso: string;
    intern: { id: string; name: string };
    deptName: string;
    daySessions: typeof sessions;
    row: AttendanceRowVM;
    rowStatus: StatusKind;
    hasReview: boolean;
    openCorr: (typeof sessions)[number]["corrections"][number] | undefined;
    creditedMinutes: number | null;
  } | null = null;
  const days: AttendanceDayVM[] = [];

  for (const [dateIso, internMap] of Array.from(dayMap.entries()).sort((a, b) => b[0].localeCompare(a[0]))) {
    const rows: AttendanceRowVM[] = [];
    let scanCount = 0;

    for (const [, daySessions] of internMap) {
      const first = daySessions[0]!;
      const intern = first.internship.intern;
      const deptName = departmentById.get(first.departmentIdSnapshot) ?? "Unassigned";

      const hasOpen = daySessions.some((s) => s.status === "OPEN");
      const hasReview = daySessions.some((s) => s.status === "REVIEW");
      const openCorr = daySessions.flatMap((s) => s.corrections)[0];
      scanCount += daySessions.reduce((sum, s) => sum + s._count.scans, 0);

      const filterKey: Exclude<AttendanceStatusFilter, "all"> =
        hasReview || openCorr ? "review" : hasOpen ? "open" : "complete";

      const rowStatus: StatusKind = hasReview
        ? { type: "session", value: "REVIEW" }
        : openCorr
            ? {
                type: "correction",
                value: openCorr.status,
                ageWorkdays:
                  openCorr.status === "PENDING"
                    ? workdaysBetween(officeDateIso(openCorr.submittedAtUtc, timeZone), todayIso, workdayList, holidayDates)
                    : 0,
              }
          : hasOpen
            ? { type: "session", value: "OPEN" }
            : { type: "session", value: "COMPLETE" };

      const credits = aggregateDayCredits(
        daySessions.map((s) => ({
          attendanceDateIso: dateIso,
          status: s.status,
          effectiveTimeInUtc: s.effectiveTimeInUtc,
          effectiveTimeOutUtc: s.effectiveTimeOutUtc,
          timezoneSnapshot: s.timezoneSnapshot,
          policyVersion: s.policyVersion,
        })),
        first.internship.requiredMinutes,
      );

      const creditedMinutes = hasOpen || hasReview ? null : (credits.byDate.get(dateIso)?.creditedMinutes ?? 0);
      const rowId = first.id;

      const row: AttendanceRowVM = {
        id: rowId,
        internId: intern.id,
        internName: intern.name,
        department: deptName,
        sessions: daySessions
          .filter((s) => s.effectiveTimeInUtc)
          .map((s) => ({
            start: formatClock(s.effectiveTimeInUtc!, s.timezoneSnapshot),
            end: s.effectiveTimeOutUtc ? formatClock(s.effectiveTimeOutUtc, s.timezoneSnapshot) : null,
          })),
        held: hasReview,
        note: openCorr
          ? { label: openCorr.status === "NEEDS_INFO" ? "waiting on intern" : "correction pending", href: `/hr/reviews/${openCorr.id}` }
          : undefined,
        creditedMinutes,
        status: rowStatus,
        filter: filterKey,
      };

      if (filters.session && (filters.session === rowId || daySessions.some((s) => s.id === filters.session))) {
        selectedTarget = {
          rowId,
          dateIso,
          intern,
          deptName,
          daySessions,
          row,
          rowStatus,
          hasReview,
          openCorr,
          creditedMinutes,
        };
      }

      if (
        (status === "all" || row.filter === status) &&
        (!department || row.department === department) &&
        (!needle || row.internName.toLowerCase().includes(needle))
      ) {
        rows.push(row);
      }
    }

    if (rows.length > 0) {
      const holiday = holidayMap.get(dateIso);
      days.push({
        dateIso,
        isToday: dateIso === todayIso,
        scans: scanCount,
        ...(holiday ? { holidayName: holiday.name } : {}),
        rows,
      });
    }
  }

  // Phase 2 (On-Demand Detail Query): hydrate scans & revisions ONLY for the selected session drawer.
  let selected: SessionDetailVM | null = null;
  if (selectedTarget) {
    const targetSessionIds = selectedTarget.daySessions.map((s) => s.id);
    const [detailScans, detailRevisions] = await Promise.all([
      // Not location_evidence: it holds the photos. The fields shown are read below.
      prisma.attendanceScan.findMany({
        where: { sessionId: { in: targetSessionIds } },
        select: {
          id: true,
          receivedAtUtc: true,
          validationStatus: true,
          validationFlags: true,
          actionSnapshot: true,
          checkpoint: { select: { name: true } },
        },
        orderBy: { receivedAtUtc: "asc" },
      }),
      prisma.attendanceRevision.findMany({
        where: { sessionId: { in: targetSessionIds } },
        include: { review: { include: { reviewer: { select: { name: true } } } } },
        orderBy: { appliedAtUtc: "desc" },
      }),
    ]);

    const { row, daySessions, dateIso, intern, deptName, rowId, rowStatus, hasReview, openCorr, creditedMinutes } =
      selectedTarget;
    const first = daySessions[0]!;
    const closed = row.sessions.filter((s) => s.end);

    const checkerIds = [
      ...new Set(
        detailScans
          .map((s) => (s.validationFlags as { hrCheckedById?: unknown } | null)?.hrCheckedById)
          .filter((v): v is string => typeof v === "string"),
      ),
    ];
    const [checkerRows, evidence] = await Promise.all([
      checkerIds.length > 0
        ? prisma.user.findMany({ where: { id: { in: checkerIds } }, select: { id: true, name: true } })
        : [],
      readScanEvidenceSummaries(detailScans.map((s) => s.id)),
    ]);
    const checkers = new Map(checkerRows.map((u) => [u.id, u.name]));

    const scansVm: SessionScanVM[] = detailScans.map((scan) => {
      const flags = (scan.validationFlags ?? {}) as { needsHrCheck?: unknown; hrCheckedById?: unknown; hrCheckedAtUtc?: unknown };
      const checkedAt = typeof flags.hrCheckedAtUtc === "string" ? new Date(flags.hrCheckedAtUtc) : null;
      const checkedBy = typeof flags.hrCheckedById === "string" ? (checkers.get(flags.hrCheckedById) ?? "HR") : null;
      const ev = evidence.get(scan.id);
      const securityWarnings = scanWarningLabels(scan.validationFlags);
      const scanDateIso = officeDateIso(scan.receivedAtUtc, timeZone);
      return {
        action: scan.actionSnapshot === "TIME_IN" ? "IN" : "OUT",
        time: formatClock(scan.receivedAtUtc, timeZone, { seconds: true }),
        dateIso: scanDateIso !== dateIso ? scanDateIso : undefined,
        qrLabel: formatCheckpointLabel(scan.checkpoint.name, scan.actionSnapshot),
        distanceM: Math.round(ev?.distanceMeters ?? 0),
        accepted: scan.validationStatus === "ACCEPTED",
        rejectReason: scanRefusalLabel(scan.validationStatus, scan.validationFlags),
        // Serve photos via lazy HR-authenticated binary endpoint instead of inlining Base64 in RSC HTML.
        photoDataUrl: ev?.hasSelfie ? scanPhotoUrl(scan.id, "selfie") : undefined,
        wallPosterDataUrl: ev?.hasWallPoster ? scanPhotoUrl(scan.id, "wall") : undefined,
        photoSha256: ev?.selfieSha256,
        securityWarnings: securityWarnings.length > 0 ? securityWarnings : undefined,
        id: scan.id,
        ...(scan.validationStatus === "ACCEPTED" && flags.needsHrCheck === true ? { needsHrCheck: true } : {}),
        ...(checkedAt && checkedBy
          ? { checkedLabel: `Checked by ${checkedBy}, ${formatShortDate(officeDateIso(checkedAt, timeZone))}` }
          : {}),
      };
    });

    selected = {
      id: rowId,
      internId: intern.id,
      internName: intern.name,
      department: deptName,
      dateIso,
      version: first.version,
      policyVersion: first.policyVersion.version,
      status: rowStatus,
      heldReason: hasReview
        ? "Overnight or out-of-policy departure. Ask the intern to submit a correction so HR can review."
        : undefined,
      effective: daySessions.map((s) => {
        const outDateIso = s.effectiveTimeOutUtc ? officeDateIso(s.effectiveTimeOutUtc, s.timezoneSnapshot) : undefined;
        return {
          timeIn: s.effectiveTimeInUtc ? formatClock(s.effectiveTimeInUtc, s.timezoneSnapshot) : null,
          timeOut: s.effectiveTimeOutUtc ? formatClock(s.effectiveTimeOutUtc, s.timezoneSnapshot) : null,
          timeOutDateIso: outDateIso && outDateIso !== dateIso ? outDateIso : undefined,
        };
      }),
      elapsedMinutes:
        closed.length && closed.length === row.sessions.length
          ? closed.reduce((sum, s) => sum + clockToMinutes(s.end!) - clockToMinutes(s.start), 0)
          : null,
      creditedMinutes,
      scans: scansVm,
      revisions: detailRevisions.map((rev) => ({
        label: `Approved by ${rev.review.reviewer.name}`,
        atLabel: `${formatShortDate(officeDateIso(rev.appliedAtUtc, timeZone))} · ${formatClock(rev.appliedAtUtc, timeZone)}`,
        ...formatSessionRevision(rev.beforeValues, rev.afterValues, timeZone),
      })),
      correction: openCorr ? { label: "Open the request", href: `/hr/reviews/${openCorr.id}` } : undefined,
      canAskForCorrection: hasReview && !openCorr,
    };
  }

  // Touch constant to keep threshold aligned
  void REVIEW_THRESHOLD_WORKDAYS;

  return {
    query,
    department,
    status,
    periodLabel: `${formatShortDate(fromIso)} – ${formatShortDate(toIso)}`,
    todayIso,
    nowClock,
    schedule: office?.latestPolicySchedule ?? { start: "08:00", end: "19:00" },
    departments: departmentNames,
    days,
    selected,
    timeZone,
    from: fromIso,
    to: toIso,
    hasCustomRange: Boolean(filters.from || filters.to),
  };
}

export async function askForCorrection(input: {
  readonly actorId: string;
  readonly sessionId: string;
  readonly correlationId: string;
}): Promise<{ readonly notified: true }> {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: input.sessionId },
    include: {
      internship: { include: { intern: { select: { id: true, name: true, email: true } } } },
    },
  });
  if (!session) {
    throw new AppError(404, "SESSION_NOT_FOUND", "Attendance session not found.", false);
  }

  const dateIso = dateToIso(session.attendanceDate);
  // Send first, so a request is never recorded as asked when no email went out.
  try {
    await sendCorrectionRequestedEmail({
      to: session.internship.intern.email,
      firstName: session.internship.intern.name.split(/\s+/)[0] || session.internship.intern.name,
      dateIso,
      correctionUrl: buildAppUrl(`/corrections/new?date=${encodeURIComponent(dateIso)}`),
    });
  } catch {
    throw new AppError(502, "MAIL_DELIVERY_FAILED", "The email could not be sent.", true);
  }

  await prisma.$transaction(async (tx) => {
    await tx.attendanceSession.update({
      where: { id: session.id },
      data: { correctionRequestedAtUtc: new Date() },
    });
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "attendance.correction_requested",
      resourceType: "attendance_session",
      resourceId: session.id,
      afterValues: {
        attendanceDate: dateIso,
        summary: `Asked ${session.internship.intern.name} to submit a correction for ${dateIso}`,
      },
      correlationId: input.correlationId,
    });
  });

  return { notified: true };
}
