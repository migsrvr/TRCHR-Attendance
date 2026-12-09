/**
 * Accepted scans that HR should look at: not on the office Wi-Fi, refused
 * tries first, a shared phone or identical coordinates. The scan still counts
 * (the owner chose flag, not block); it waits in Needs you until HR marks it
 * checked. A held (REVIEW) session would earn no hours, so the flag lives on
 * the scan's validation flags instead.
 */

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { AppError } from "@/lib/http/errors";
import { officeDateIso } from "@/lib/ui/format";
import { scanWarningLabels } from "@/lib/ui/scan-flags";
import type { NeedsYouItemVM } from "@/lib/ui/view-models";
import { recordAuditEvent } from "@/modules/audit";

/** Flagged scans older than this drop out of Needs you. */
export const FLAGGED_SCAN_WINDOW_DAYS = 14;

/** Accepted scans still waiting for HR, received after `since`. */
export function flaggedScanWhere(since: Date): Prisma.AttendanceScanWhereInput {
  return {
    validationStatus: "ACCEPTED",
    receivedAtUtc: { gte: since },
    validationFlags: { path: ["needsHrCheck"], equals: true },
  };
}

export function flaggedScanWindowStart(now = new Date()): Date {
  return new Date(now.getTime() - FLAGGED_SCAN_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

export async function countFlaggedScans(now = new Date()): Promise<number> {
  return prisma.attendanceScan.count({ where: flaggedScanWhere(flaggedScanWindowStart(now)) });
}

/** Needs you rows for flagged scans, oldest first, linking to the session drawer. `take` keeps only the oldest few. */
export async function listFlaggedScanItems(timeZone: string, now = new Date(), take?: number): Promise<NeedsYouItemVM[]> {
  // Only the fields shown: location evidence also holds the photos.
  const scans = await prisma.attendanceScan.findMany({
    ...(take !== undefined ? { take } : {}),
    where: flaggedScanWhere(flaggedScanWindowStart(now)),
    select: {
      id: true,
      sessionId: true,
      receivedAtUtc: true,
      validationFlags: true,
      internship: { select: { intern: { select: { name: true } } } },
    },
    orderBy: [{ receivedAtUtc: "asc" }, { id: "asc" }],
  });
  return scans.map((scan) => ({
    id: scan.id,
    href: scan.sessionId ? `/hr/attendance?session=${encodeURIComponent(scan.sessionId)}#session-detail` : "/hr/attendance",
    internName: scan.internship.intern.name,
    subject: "scan",
    dateIso: officeDateIso(scan.receivedAtUtc, timeZone),
    detail: scanWarningLabels(scan.validationFlags).join(" · ") || "Flagged scan",
    jevRead: false,
    status: { type: "scan", value: "ACCEPTED" },
    ageDays: Math.max(0, Math.floor((now.getTime() - scan.receivedAtUtc.getTime()) / (24 * 60 * 60 * 1000))),
  }));
}

/** HR has looked at a flagged scan. Keeps the flags; records who checked it and when. */
export async function markScanChecked(input: {
  readonly actorId: string;
  readonly scanId: string;
  readonly correlationId: string;
}): Promise<{ readonly checkedAtUtc: string }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "attendance_scan" WHERE id = ${input.scanId}::uuid FOR UPDATE`;
    const scan = await tx.attendanceScan.findUnique({
      where: { id: input.scanId },
      select: { id: true, validationStatus: true, validationFlags: true, internshipId: true },
    });
    if (!scan) throw new AppError(404, "SCAN_NOT_FOUND", "Scan not found.", false);
    const flags = (scan.validationFlags ?? {}) as Record<string, Prisma.JsonValue>;
    if (scan.validationStatus !== "ACCEPTED" || flags.needsHrCheck !== true) {
      throw new AppError(409, "NOTHING_TO_CHECK", "This scan has nothing waiting for HR.", false);
    }

    const checkedAtUtc = new Date().toISOString();
    const { needsHrCheck: _cleared, ...rest } = flags;
    await tx.attendanceScan.update({
      where: { id: scan.id },
      data: { validationFlags: { ...rest, hrCheckedAtUtc: checkedAtUtc, hrCheckedById: input.actorId } as Prisma.InputJsonObject },
      // The row holds the photos: return only the id.
      select: { id: true },
    });
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "attendance.scan_flag_checked",
      resourceType: "attendance_scan",
      resourceId: scan.id,
      afterValues: { internshipId: scan.internshipId, summary: "Marked a flagged scan as checked" },
      correlationId: input.correlationId,
    });
    return { checkedAtUtc };
  });
}
