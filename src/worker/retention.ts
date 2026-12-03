/**
 * Operational retention cleanup (Technical Design v1.0 sections 4 & 9).
 *
 * Removes scan photo data past its retention period, and prunes transient
 * operational rows while strictly preserving every immutable attendance and audit table (AttendanceSession, AttendanceScan,
 * AttendanceRevision, CorrectionRequest, HrReview, JevAssessment, AuditEvent).
 */

import { prisma } from "@/lib/db";
import { logInfo, logWarn } from "@/lib/http/logger";

export interface RetentionCleanupOptions {
  readonly now?: Date;
  /** Delete expired ScanIntent rows older than this many hours (default: 24). */
  readonly intentRetentionHours?: number;
  /** Delete aged ScanReceipt rows older than this many days (default: 90). */
  readonly receiptRetentionDays?: number;
  /** Delete terminal ReviewJob rows (SUCCEEDED/FAILED) older than this many days (default: 90). */
  readonly completedJobRetentionDays?: number;
  /** Environment source for PHOTO_RETENTION_DAYS (default: process.env). */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface RetentionCleanupResult {
  readonly deletedIntents: number;
  readonly deletedReceipts: number;
  readonly deletedReviewJobs: number;
  readonly purgedPhotoScans: number;
}

export interface RetentionDb {
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<number>;
  readonly scanIntent: {
    deleteMany(args: { where: { expiresAtUtc: { lt: Date } } }): Promise<{ count: number }>;
  };
  readonly scanReceipt: {
    deleteMany(args: { where: { receivedAtUtc: { lt: Date } } }): Promise<{ count: number }>;
  };
  readonly reviewJob: {
    deleteMany(args: {
      where: { state: { in: ("SUCCEEDED" | "FAILED")[] }; updatedAt: { lt: Date } };
    }): Promise<{ count: number }>;
  };
}

export const DEFAULT_INTENT_RETENTION_HOURS = 24;
export const DEFAULT_RECEIPT_RETENTION_DAYS = 90;
export const DEFAULT_COMPLETED_JOB_RETENTION_DAYS = 90;

export const DEFAULT_PHOTO_RETENTION_DAYS = 90;

/** Photo deletion cannot be undone, so an unreadable setting means "delete nothing". */
function photoRetentionDays(raw: string | undefined): number | null {
  const value = raw?.trim();
  if (!value) return DEFAULT_PHOTO_RETENTION_DAYS;
  const days = Number(value);
  return Number.isInteger(days) && days > 0 ? days : null;
}

/** Strips the two photo blobs only; the scan row, hashes, GPS and flags stay. */
async function purgeScanPhotos(db: RetentionDb, now: Date, rawDays: string | undefined): Promise<number> {
  const days = photoRetentionDays(rawDays);
  if (days === null) {
    logWarn("worker.photo_retention_invalid", { value: rawDays });
    return 0;
  }
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return db.$executeRaw`
    UPDATE "attendance_scan"
    SET "location_evidence" = ("location_evidence" - 'selfieDataUrl' - 'wallPosterDataUrl')
      || jsonb_build_object('photosPurgedAtUtc', ${now.toISOString()}::text)
    WHERE "received_at_utc" < ${cutoff}
      AND jsonb_exists_any("location_evidence", array['selfieDataUrl', 'wallPosterDataUrl'])
  `;
}

export async function runRetentionCleanup(
  options: RetentionCleanupOptions = {},
  db: RetentionDb = prisma,
): Promise<RetentionCleanupResult> {
  const now = options.now ?? new Date();
  const intentHours = options.intentRetentionHours ?? DEFAULT_INTENT_RETENTION_HOURS;
  const receiptDays = options.receiptRetentionDays ?? DEFAULT_RECEIPT_RETENTION_DAYS;
  const jobDays = options.completedJobRetentionDays ?? DEFAULT_COMPLETED_JOB_RETENTION_DAYS;

  const intentCutoff = new Date(now.getTime() - intentHours * 60 * 60 * 1000);
  const receiptCutoff = new Date(now.getTime() - receiptDays * 24 * 60 * 60 * 1000);
  const jobCutoff = new Date(now.getTime() - jobDays * 24 * 60 * 60 * 1000);

  const [intents, receipts, jobs, purgedPhotoScans] = await Promise.all([
    db.scanIntent.deleteMany({
      where: { expiresAtUtc: { lt: intentCutoff } },
    }),
    db.scanReceipt.deleteMany({
      where: { receivedAtUtc: { lt: receiptCutoff } },
    }),
    db.reviewJob.deleteMany({
      where: {
        state: { in: ["SUCCEEDED", "FAILED"] },
        updatedAt: { lt: jobCutoff },
      },
    }),
    purgeScanPhotos(db, now, (options.env ?? process.env).PHOTO_RETENTION_DAYS),
  ]);

  const result: RetentionCleanupResult = {
    deletedIntents: intents.count,
    deletedReceipts: receipts.count,
    deletedReviewJobs: jobs.count,
    purgedPhotoScans,
  };

  logInfo("worker.retention_cleanup", { ...result });
  return result;
}
