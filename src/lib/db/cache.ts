/**
 * Tier 1 Cross-Request Metadata Cache (Office config, active policy, departments).
 *
 * Uses Next.js `unstable_cache` with short TTL (60s) and explicit tag
 * revalidation on HR mutations (expire: 0, so edits show at once) so navigation across HR pages does not repeat
 * identical `office` and `department` round-trips to remote Neon PostgreSQL.
 *
 * Automatically bypasses Next.js incremental cache inside Vitest (`NODE_ENV=test`)
 * where Next's request/cache context is not active.
 */

import { revalidateTag, unstable_cache } from "next/cache";
import { cache } from "react";

import { prisma } from "@/lib/db";
import { POLICY_IN_EFFECT_ORDER, policyInEffectWhere, workdaysOfSchedule } from "@/lib/db/policy-in-effect";
import { isSchemaBehindError } from "@/lib/db/schema-errors";
import type { HolidayTypeValue } from "@/lib/holidays/ph-presets";
import { policyToUiRules } from "@/modules/attendance/credit";

export const OFFICE_CACHE_TAG = "trchr-office-metadata";
export const DEPARTMENTS_CACHE_TAG = "trchr-departments";
export const HOLIDAYS_CACHE_TAG = "trchr-office-holidays";

export interface CachedOfficeMetadata {
  readonly id: string;
  readonly name: string;
  readonly timezone: string;
  readonly geofenceRadiusMeters: number;
  readonly maxAccuracyMeters: number;
  readonly latestPolicyVersion: number | null;
  readonly latestPolicySchedule: { readonly start: string; readonly end: string };
  /** Weekdays (0 = Sunday) of the policy in effect, Monday to Friday if there is none. */
  readonly workdays: readonly number[];
}

export interface CachedDepartment {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
}

export interface CachedHoliday {
  readonly id: string;
  readonly date: string;
  readonly name: string;
  readonly type: HolidayTypeValue;
}

async function fetchOfficeMetadata(): Promise<CachedOfficeMetadata | null> {
  const office = await prisma.office.findFirst({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      timezone: true,
      geofenceRadiusMeters: true,
      maxAccuracyMeters: true,
      policyVersions: {
        // Cached for 60 s, so a new policy shows within a minute of its start.
        where: policyInEffectWhere(new Date()),
        orderBy: POLICY_IN_EFFECT_ORDER,
        take: 1,
        select: {
          version: true,
          scheduleRules: true,
          breakRules: true,
          creditRules: true,
        },
      },
    },
  });

  if (!office) return null;
  const latest = office.policyVersions?.[0];

  return {
    id: office.id,
    name: office.name,
    timezone: office.timezone,
    geofenceRadiusMeters: office.geofenceRadiusMeters,
    maxAccuracyMeters: office.maxAccuracyMeters,
    latestPolicyVersion: latest?.version ?? null,
    latestPolicySchedule: timelineHours(latest),
    workdays: workdaysOfSchedule(latest?.scheduleRules),
  };
}

const DEFAULT_TIMELINE_HOURS = { start: "08:00", end: "19:00" } as const;

/** The policy's first work window, read the same way as the policy screen. Display only. */
function timelineHours(
  policy: Parameters<typeof policyToUiRules>[0] | undefined,
): CachedOfficeMetadata["latestPolicySchedule"] {
  if (!policy) return DEFAULT_TIMELINE_HOURS;
  try {
    const rules = policyToUiRules(policy);
    return { start: rules.start, end: rules.end };
  } catch {
    return DEFAULT_TIMELINE_HOURS;
  }
}

async function fetchDepartments(): Promise<readonly CachedDepartment[]> {
  return prisma.department.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, active: true },
  });
}

async function fetchOfficeHolidays(officeId: string): Promise<CachedHoliday[]> {
  if (!prisma.holiday) return [];
  try {
    const rows = await prisma.holiday.findMany({
      where: { officeId },
      orderBy: { date: "asc" },
      select: { id: true, date: true, name: true, type: true },
    });
    return rows.map((row) => ({
      id: row.id,
      date: row.date.toISOString().slice(0, 10),
      name: row.name,
      type: row.type,
    }));
  } catch (error) {
    // Hot pages stay up if code deploys before migration 0006_office_holidays.
    if (isSchemaBehindError(error)) return [];
    throw error;
  }
}

const cachedOfficeAcrossRequests = unstable_cache(fetchOfficeMetadata, [OFFICE_CACHE_TAG], {
  revalidate: 60,
  tags: [OFFICE_CACHE_TAG],
});

const cachedDepartmentsAcrossRequests = unstable_cache(fetchDepartments, [DEPARTMENTS_CACHE_TAG], {
  revalidate: 60,
  tags: [DEPARTMENTS_CACHE_TAG],
});

const cachedHolidaysAcrossRequests = unstable_cache(fetchOfficeHolidays, [HOLIDAYS_CACHE_TAG], {
  revalidate: 60,
  tags: [HOLIDAYS_CACHE_TAG],
});

/** Per-request + cross-request cached office metadata. */
export const getCachedOfficeMetadata = cache(async (): Promise<CachedOfficeMetadata | null> => {
  if (process.env.NODE_ENV === "test") {
    return fetchOfficeMetadata();
  }
  try {
    return await cachedOfficeAcrossRequests();
  } catch {
    return fetchOfficeMetadata();
  }
});

/** Per-request + cross-request cached departments list. */
export const getCachedDepartments = cache(async (): Promise<readonly CachedDepartment[]> => {
  if (process.env.NODE_ENV === "test") {
    return fetchDepartments();
  }
  try {
    return await cachedDepartmentsAcrossRequests();
  } catch {
    return fetchDepartments();
  }
});

/** Per-request + cross-request cached office holidays. Fails open to [] when schema is behind. */
export const getCachedOfficeHolidays = cache(async (officeId: string): Promise<CachedHoliday[]> => {
  if (process.env.NODE_ENV === "test") {
    return fetchOfficeHolidays(officeId);
  }
  try {
    return await cachedHolidaysAcrossRequests(officeId);
  } catch {
    return fetchOfficeHolidays(officeId);
  }
});

export function invalidateOfficeCache(): void {
  if (process.env.NODE_ENV === "test") return;
  try {
    revalidateTag(OFFICE_CACHE_TAG, { expire: 0 });
  } catch {
    // Safe no-op outside Next.js request/action context (e.g. CLI scripts)
  }
}

export function invalidateDepartmentsCache(): void {
  if (process.env.NODE_ENV === "test") return;
  try {
    revalidateTag(DEPARTMENTS_CACHE_TAG, { expire: 0 });
  } catch {
    // Safe no-op outside Next.js request/action context
  }
}

export function invalidateHolidaysCache(): void {
  if (process.env.NODE_ENV === "test") return;
  try {
    revalidateTag(HOLIDAYS_CACHE_TAG, { expire: 0 });
  } catch {
    // Safe no-op outside Next.js request/action context
  }
}
