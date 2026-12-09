/**
 * Attendance policy rules and a preview of how they credit one day.
 * Delegates directly to the canonical deterministic calculation engine
 * (src/domain/calculation/engine.ts) so the policy editor, dashboards, and DTR
 * exports always produce identical results.
 */

import { calculateDailyCredit } from "@/domain/calculation/engine";
import type { AttendancePolicy } from "@/domain/calculation/types";
import { uiRoundingToCreditRounding } from "@/domain/policy/schemas";
import { clockToMinutes } from "@/lib/ui/timeline";

export type Rounding = "none" | "down5" | "down15" | "nearest15";

export interface PolicyRules {
  /** 0 = Sunday … 6 = Saturday. */
  workdays: number[];
  start: string;
  end: string;
  breakMinutes: number;
  breakWindow: { start: string; end: string };
  gapCountsTowardBreak: boolean;
  capMinutes: number;
  rounding: Rounding;
}

export const ROUNDING_OPTIONS: { value: Rounding; label: string }[] = [
  { value: "none", label: "None, whole minutes" },
  { value: "down5", label: "Round down to 5 minutes" },
  { value: "down15", label: "Round down to 15 minutes" },
  { value: "nearest15", label: "Nearest 15 minutes" },
];

export const roundingLabel = (rounding: Rounding) =>
  ROUNDING_OPTIONS.find((option) => option.value === rounding)!.label;

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** "Mon–Fri", or a list when the days aren't consecutive. */
export function workdaysLabel(workdays: number[]): string {
  const sorted = [...workdays].sort((a, b) => a - b);
  if (!sorted.length) return "No workdays";
  const consecutive = sorted.every((day, index) => index === 0 || day === sorted[index - 1]! + 1);
  return consecutive && sorted.length > 2
    ? `${WEEKDAYS[sorted[0]!]}–${WEEKDAYS[sorted.at(-1)!]}`
    : sorted.map((day) => WEEKDAYS[day]).join(", ");
}

export interface DayCredit {
  inside: number;
  gapInWindow: number;
  breakOwed: number;
  beforeRounding: number;
  credited: number;
  /** The daily cap cut it. */
  capped: boolean;
  /** Time outside the schedule was left out ("Capped at schedule"). */
  clipped: boolean;
}

/**
 * "HH:MM" to minutes, or null when empty or unreadable. An end may be "24:00"
 * (midnight at the end of the day): stored windows can end at 1440 minutes.
 */
export function policyClockToMinutes(clock: string, edge: "start" | "end"): number | null {
  if (edge === "end" && clock === "24:00") return 24 * 60;
  try {
    return clockToMinutes(clock);
  } catch {
    return null;
  }
}

function requireClock(clock: string, edge: "start" | "end"): number {
  const minutes = policyClockToMinutes(clock, edge);
  if (minutes === null) throw new Error(`Invalid clock time: ${clock}`);
  return minutes;
}

/** Throws on unreadable times: run validatePolicy first. */
export function policyRulesToAttendancePolicy(rules: PolicyRules, version = 1): AttendancePolicy {
  const { roundingMode, roundingUnitMinutes } = uiRoundingToCreditRounding(rules.rounding);
  return {
    version,
    workdays: rules.workdays,
    scheduleRules: [{ startMinutes: requireClock(rules.start, "start"), endMinutes: requireClock(rules.end, "end") }],
    breakRules:
      rules.breakMinutes > 0
        ? [
            {
              requiredBreakMinutes: rules.breakMinutes,
              windowStartMinutes: requireClock(rules.breakWindow.start, "start"),
              windowEndMinutes: requireClock(rules.breakWindow.end, "end"),
              gapCountsTowardBreak: rules.gapCountsTowardBreak,
            },
          ]
        : [],
    creditRules: {
      roundingMode,
      roundingUnitMinutes,
      dailyCapMinutes: rules.capMinutes,
    },
  };
}

export function creditDay(sessions: { start: string; end: string }[], rules: PolicyRules): DayCredit {
  const referenceDate = "2026-10-19";
  const intervals = sessions.map((session) => ({
    timeInUtc: new Date(`${referenceDate}T${session.start}:00Z`),
    timeOutUtc: new Date(`${referenceDate}T${session.end}:00Z`),
  }));

  const policy = policyRulesToAttendancePolicy(rules);
  const effectiveUnit = policy.creditRules.roundingMode === "NONE" ? 1 : policy.creditRules.roundingUnitMinutes;
  // Guard preview while user is mid-edit with a temporary cap not divisible by unit
  const safePolicy: AttendancePolicy =
    policy.creditRules.dailyCapMinutes > 0 && policy.creditRules.dailyCapMinutes % effectiveUnit === 0
      ? policy
      : {
          ...policy,
          creditRules: {
            ...policy.creditRules,
            dailyCapMinutes: Math.max(
              effectiveUnit,
              Math.floor(Math.max(rules.capMinutes, 0) / effectiveUnit) * effectiveUnit,
            ),
          },
        };

  const result = calculateDailyCredit(intervals, safePolicy, {
    attendanceDate: referenceDate,
    timeZone: "UTC",
  });

  return {
    inside: result.insideMinutes,
    gapInWindow: result.gapInWindowMinutes,
    breakOwed: result.appliedBreakDeductionMinutes,
    beforeRounding: result.beforeRoundingMinutes,
    credited: result.creditedMinutes,
    capped: result.capped,
    clipped: result.clipped,
  };
}

/** "8h 00m", "7h30m", "8" (hours) → minutes; null if unreadable. */
export function parseDuration(text: string): number | null {
  const value = text.trim().toLowerCase();
  const full = value.match(/^(\d{1,2})\s*h(?:\s*(\d{1,2})\s*m)?$/);
  if (full) return Number(full[1]) * 60 + Number(full[2] ?? 0);
  if (/^\d{1,2}$/.test(value)) return Number(value) * 60;
  return null;
}

export type PolicyErrors = Partial<
  Record<"workdays" | "schedule" | "breakMinutes" | "breakWindow" | "capMinutes", string>
>;

/** Never throws: an empty or unreadable time is reported on its field. */
export function validatePolicy(rules: PolicyRules): PolicyErrors {
  const errors: PolicyErrors = {};
  const start = policyClockToMinutes(rules.start, "start");
  const end = policyClockToMinutes(rules.end, "end");
  if (!rules.workdays.length) errors.workdays = "Pick at least one workday.";
  if (start === null || end === null) errors.schedule = "Enter a start and end time.";
  else if (end <= start) errors.schedule = "The schedule must end after it starts.";
  if (!Number.isInteger(rules.breakMinutes) || rules.breakMinutes < 0 || rules.breakMinutes > 120) {
    errors.breakMinutes = "Use a break between 0 and 120 minutes.";
  }
  const breakStart = policyClockToMinutes(rules.breakWindow.start, "start");
  const breakEnd = policyClockToMinutes(rules.breakWindow.end, "end");
  if (breakStart === null || breakEnd === null) errors.breakWindow = "Enter the break window times.";
  else if (breakEnd <= breakStart) errors.breakWindow = "The break window must end after it starts.";
  if (!Number.isInteger(rules.capMinutes) || rules.capMinutes <= 0 || rules.capMinutes > 24 * 60) {
    errors.capMinutes = "Enter a daily cap like 8h 00m.";
  } else {
    const { roundingMode, roundingUnitMinutes } = uiRoundingToCreditRounding(rules.rounding);
    if (roundingMode !== "NONE" && rules.capMinutes % roundingUnitMinutes !== 0) {
      errors.capMinutes = `Daily cap must be a multiple of ${roundingUnitMinutes} minutes for this rounding setting.`;
    }
  }
  return errors;
}

/**
 * A new version must start tomorrow or later at the office (the server refuses
 * anything earlier with START_IN_PAST). Null when the date is fine.
 */
export function policyStartProblem(fromIso: string, todayIso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromIso)) return "Pick the date it applies from.";
  return fromIso <= todayIso ? "Pick a date from tomorrow on." : null;
}

const FIELDS: (keyof PolicyRules)[] = [
  "workdays",
  "start",
  "end",
  "breakMinutes",
  "breakWindow",
  "gapCountsTowardBreak",
  "capMinutes",
  "rounding",
];

export function changedFields(base: PolicyRules, draft: PolicyRules): (keyof PolicyRules)[] {
  return FIELDS.filter((field) => JSON.stringify(base[field]) !== JSON.stringify(draft[field]));
}
