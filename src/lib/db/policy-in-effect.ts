import type { Prisma } from "@prisma/client";

import { DEFAULT_WORKDAYS } from "@/lib/ui/dtr";

/**
 * The one rule for "the policy in effect": the highest published version whose
 * start time has come. A policy published today for tomorrow is not in effect yet.
 * Use with `orderBy: POLICY_IN_EFFECT_ORDER` and take the first row.
 */
export function policyInEffectWhere(at: Date, officeId?: string): Prisma.AttendancePolicyVersionWhereInput {
  return { ...(officeId ? { officeId } : {}), status: "PUBLISHED", effectiveFromUtc: { lte: at } };
}

export const POLICY_IN_EFFECT_ORDER = { version: "desc" } as const satisfies Prisma.AttendancePolicyVersionOrderByWithRelationInput;

/** The same rule for policies already loaded: the highest published version in effect at `at`. */
export function pickPolicyInEffect<T extends { status: string; version: number; effectiveFromUtc: Date }>(
  rows: readonly T[],
  at: Date,
): T | null {
  let best: T | null = null;
  for (const row of rows) {
    if (row.status !== "PUBLISHED" || row.effectiveFromUtc > at) continue;
    if (!best || row.version > best.version) best = row;
  }
  return best;
}

/** Weekdays (0 = Sunday) a policy's schedule lists, Monday to Friday if it lists none. */
export function workdaysOfSchedule(scheduleRules: unknown): readonly number[] {
  const workdays = (scheduleRules as { workdays?: unknown } | null | undefined)?.workdays;
  return Array.isArray(workdays) && workdays.length > 0 ? (workdays as number[]) : DEFAULT_WORKDAYS;
}
