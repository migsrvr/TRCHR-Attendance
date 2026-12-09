/**
 * Shared attendance credit aggregation, policy-to-UI conversion, and scan
 * timing helpers used across attendance, accounts, corrections, and reports.
 */

import type { AttendanceSessionStatus } from "@prisma/client";

import { calculateDailyCredit } from "@/domain/calculation/engine";
import type { DailyCreditResult } from "@/domain/calculation/types";
import { creditRoundingToUiRounding, parseStoredPolicy } from "@/domain/policy/schemas";
import type { PolicyRules } from "@/lib/ui/policy";

/** Covers the QR read, the selfie the intern takes, the GPS fix and the save. */
export const INTENT_LIFETIME_MS = 180_000;
export const MAX_LOCATION_AGE_MS = 30_000;
export const MAX_LOCATION_FUTURE_SKEW_MS = 5_000;

export interface CreditableSessionRow {
  readonly attendanceDateIso: string;
  readonly status: AttendanceSessionStatus;
  readonly effectiveTimeInUtc: Date | null;
  readonly effectiveTimeOutUtc: Date | null;
  readonly timezoneSnapshot: string;
  readonly policyVersion: {
    readonly version: number;
    readonly scheduleRules: unknown;
    readonly breakRules: unknown;
    readonly creditRules: unknown;
  };
}

export interface AggregatedCredits {
  readonly byDate: Map<string, DailyCreditResult>;
  readonly totalCreditedMinutes: number;
  readonly remainingMinutes: number;
}

export function dateToIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function minutesToClock(minutes: number): string {
  const safe = Math.max(0, Math.min(24 * 60, Math.trunc(minutes)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function policyToUiRules(row: {
  readonly version: number;
  readonly scheduleRules: unknown;
  readonly breakRules: unknown;
  readonly creditRules: unknown;
}): PolicyRules {
  const parsed = parseStoredPolicy(row);
  const firstWindow = parsed.scheduleRules[0] ?? { startMinutes: 8 * 60, endMinutes: 19 * 60 };
  const firstBreak = parsed.breakRules[0];
  return {
    workdays: [...(parsed.workdays ?? [1, 2, 3, 4, 5])],
    start: minutesToClock(firstWindow.startMinutes),
    end: minutesToClock(firstWindow.endMinutes),
    breakMinutes: firstBreak?.requiredBreakMinutes ?? 0,
    breakWindow: {
      start: minutesToClock(firstBreak?.windowStartMinutes ?? 12 * 60),
      end: minutesToClock(firstBreak?.windowEndMinutes ?? 14 * 60),
    },
    gapCountsTowardBreak: firstBreak?.gapCountsTowardBreak ?? true,
    capMinutes: parsed.creditRules.dailyCapMinutes,
    rounding: creditRoundingToUiRounding(
      parsed.creditRules.roundingMode,
      parsed.creditRules.roundingUnitMinutes,
    ),
  };
}

/**
 * Group eligible COMPLETE sessions by office-local attendance date and run the
 * deterministic calculation engine once per day using that day's pinned policy.
 */
export function aggregateDayCredits(
  sessions: readonly CreditableSessionRow[],
  requiredMinutes: number,
): AggregatedCredits {
  const grouped = new Map<string, CreditableSessionRow[]>();

  for (const session of sessions) {
    if (session.status !== "COMPLETE") continue;
    if (!session.effectiveTimeInUtc || !session.effectiveTimeOutUtc) continue;
    const list = grouped.get(session.attendanceDateIso);
    if (list) list.push(session);
    else grouped.set(session.attendanceDateIso, [session]);
  }

  const byDate = new Map<string, DailyCreditResult>();
  let totalCreditedMinutes = 0;

  for (const [dateIso, daySessions] of grouped) {
    const first = daySessions[0]!;
    const policy = parseStoredPolicy(first.policyVersion);
    const intervals = daySessions.map((s) => ({
      timeInUtc: s.effectiveTimeInUtc!,
      timeOutUtc: s.effectiveTimeOutUtc!,
    }));
    const daily = calculateDailyCredit(intervals, policy, {
      attendanceDate: dateIso,
      timeZone: first.timezoneSnapshot,
    });
    byDate.set(dateIso, daily);
    totalCreditedMinutes += daily.creditedMinutes;
  }

  return {
    byDate,
    totalCreditedMinutes,
    remainingMinutes: Math.max(requiredMinutes - totalCreditedMinutes, 0),
  };
}

/**
 * Minutes approving a correction would add: the day's credit with the proposed
 * times applied the way approval applies them, minus the day's credit now.
 * A linked session takes the new times and becomes complete; otherwise a new
 * session is added under the day's policy, or `policyFor(time in)` if the day
 * has none. 0 when the times would be refused.
 */
export function correctionCreditGain(input: {
  readonly dateIso: string;
  readonly timeZone: string;
  /** Every session on that date, with its id. */
  readonly daySessions: readonly (CreditableSessionRow & { readonly id: string })[];
  readonly sessionId: string | null;
  readonly proposedTimeInUtc: Date | null;
  readonly proposedTimeOutUtc: Date | null;
  readonly policyFor: (timeInUtc: Date) => CreditableSessionRow["policyVersion"] | null;
}): number {
  const target = input.sessionId ? input.daySessions.find((s) => s.id === input.sessionId) : undefined;
  if (input.sessionId && !target) return 0;
  const timeIn = input.proposedTimeInUtc ?? target?.effectiveTimeInUtc ?? null;
  const timeOut = input.proposedTimeOutUtc ?? target?.effectiveTimeOutUtc ?? null;
  if (!timeIn || !timeOut || timeOut <= timeIn) return 0;

  const policyVersion = target?.policyVersion ?? input.daySessions[0]?.policyVersion ?? input.policyFor(timeIn);
  if (!policyVersion) return 0;
  const corrected: CreditableSessionRow = {
    attendanceDateIso: input.dateIso,
    status: "COMPLETE",
    effectiveTimeInUtc: timeIn,
    effectiveTimeOutUtc: timeOut,
    timezoneSnapshot: target?.timezoneSnapshot ?? input.timeZone,
    policyVersion,
  };
  const after = target ? input.daySessions.map((s) => (s === target ? corrected : s)) : [...input.daySessions, corrected];

  try {
    const credited = (rows: readonly CreditableSessionRow[]) =>
      aggregateDayCredits(rows, 0).byDate.get(input.dateIso)?.creditedMinutes ?? 0;
    return Math.max(0, credited(after) - credited(input.daySessions));
  } catch {
    return 0;
  }
}

/** Whether an office-local date falls inside the internship (both ends inclusive). */
export function internshipDateGate(
  todayIso: string,
  startDate: Date,
  endDate: Date | null,
): "OK" | "NOT_STARTED" | "ENDED" {
  if (todayIso < dateToIso(startDate)) return "NOT_STARTED";
  if (endDate && todayIso > dateToIso(endDate)) return "ENDED";
  return "OK";
}

export function validateLocationFreshness(
  capturedAtUtc: Date,
  serverNowUtc: Date,
): { readonly ok: true } | { readonly ok: false; readonly code: "LOCATION_STALE" } {
  const ageMs = serverNowUtc.getTime() - capturedAtUtc.getTime();
  if (!Number.isFinite(ageMs)) return { ok: false, code: "LOCATION_STALE" };
  if (ageMs > MAX_LOCATION_AGE_MS || ageMs < -MAX_LOCATION_FUTURE_SKEW_MS) {
    return { ok: false, code: "LOCATION_STALE" };
  }
  return { ok: true };
}

export function computeIntentExpiry(
  credentialExpiresAtUtc: Date,
  serverNowUtc: Date,
  intentLifetimeMs = INTENT_LIFETIME_MS,
): Date {
  const maxIntentTime = serverNowUtc.getTime() + intentLifetimeMs;
  return new Date(Math.min(credentialExpiresAtUtc.getTime(), maxIntentTime));
}
