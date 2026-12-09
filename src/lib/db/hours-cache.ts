/**
 * Credited minutes per internship, for the HR Overview's hours lists.
 *
 * Working these out means reading every finished session, so the totals are
 * cached across requests for 60 s. A saved scan, a correction decision and a
 * policy publish (the office tag) clear them at once. The internships asked for
 * are part of the cache key, so a new or re-enabled intern is never missed.
 *
 * Bypasses Next.js caching inside Vitest (`NODE_ENV=test`), like `cache.ts`.
 */

import { revalidateTag, unstable_cache } from "next/cache";

import { prisma } from "@/lib/db";
import { OFFICE_CACHE_TAG } from "@/lib/db/cache";
import { aggregateDayCredits, dateToIso } from "@/modules/attendance/credit";

export const HOURS_CACHE_TAG = "trchr-hours";

/** Internship id → credited minutes from finished sessions (0 when it has none). */
export type CreditedMinutesByInternship = Readonly<Record<string, number>>;

async function fetchCreditedMinutes(internshipIds: readonly string[]): Promise<CreditedMinutesByInternship> {
  if (internshipIds.length === 0) return {};
  const sessions = await prisma.attendanceSession.findMany({
    where: { internshipId: { in: [...internshipIds] }, status: "COMPLETE" },
    select: {
      internshipId: true,
      attendanceDate: true,
      status: true,
      effectiveTimeInUtc: true,
      effectiveTimeOutUtc: true,
      timezoneSnapshot: true,
      policyVersion: { select: { version: true, scheduleRules: true, breakRules: true, creditRules: true } },
    },
  });

  const byInternship = new Map<string, typeof sessions>();
  for (const session of sessions) {
    const list = byInternship.get(session.internshipId);
    if (list) list.push(session);
    else byInternship.set(session.internshipId, [session]);
  }

  const totals: Record<string, number> = {};
  for (const id of internshipIds) {
    const rows = byInternship.get(id) ?? [];
    // Required minutes only change "remaining", which is not used here.
    totals[id] = aggregateDayCredits(
      rows.map((s) => ({
        attendanceDateIso: dateToIso(s.attendanceDate),
        status: s.status,
        effectiveTimeInUtc: s.effectiveTimeInUtc,
        effectiveTimeOutUtc: s.effectiveTimeOutUtc,
        timezoneSnapshot: s.timezoneSnapshot,
        policyVersion: s.policyVersion,
      })),
      0,
    ).totalCreditedMinutes;
  }
  return totals;
}

const cachedAcrossRequests = unstable_cache(fetchCreditedMinutes, [HOURS_CACHE_TAG], {
  revalidate: 60,
  tags: [HOURS_CACHE_TAG, OFFICE_CACHE_TAG],
});

export async function getCreditedMinutesByInternship(internshipIds: readonly string[]): Promise<CreditedMinutesByInternship> {
  const ids = [...new Set(internshipIds)].sort();
  if (process.env.NODE_ENV === "test") return fetchCreditedMinutes(ids);
  try {
    return await cachedAcrossRequests(ids);
  } catch {
    return fetchCreditedMinutes(ids);
  }
}

/** Call after anything that can change credited hours: a saved scan or a correction decision. */
export function invalidateHoursCache(): void {
  if (process.env.NODE_ENV === "test") return;
  try {
    revalidateTag(HOURS_CACHE_TAG, { expire: 0 });
  } catch {
    // Safe no-op outside a Next.js request (e.g. CLI scripts)
  }
}
