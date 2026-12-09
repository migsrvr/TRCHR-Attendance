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
import { policyToUiRules } from "@/modules/attendance/credit";

export const OFFICE_CACHE_TAG = "trchr-office-metadata";
export const DEPARTMENTS_CACHE_TAG = "trchr-departments";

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
  const latest = office.policyVersions[0];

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

const cachedOfficeAcrossRequests = unstable_cache(fetchOfficeMetadata, [OFFICE_CACHE_TAG], {
  revalidate: 60,
  tags: [OFFICE_CACHE_TAG],
});

const cachedDepartmentsAcrossRequests = unstable_cache(fetchDepartments, [DEPARTMENTS_CACHE_TAG], {
  revalidate: 60,
  tags: [DEPARTMENTS_CACHE_TAG],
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
