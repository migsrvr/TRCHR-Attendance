/**
 * Internship hours progress for display. Credited minutes come from the
 * calculation engine; this only derives percentages and pace.
 */

import { workdaysBetween } from "@/lib/ui/dtr";
import type { HoursRowVM } from "@/lib/ui/view-models";

export interface HoursProgressInput {
  creditedMinutes: number;
  requiredMinutes: number;
  /** Workdays left until the end date, if known. */
  workdaysLeft?: number;
}

export interface HoursProgress {
  percent: number;
  remainingMinutes: number;
  /** Minutes per remaining workday to finish on time, rounded up to 5 minutes. */
  pacePerWorkdayMinutes?: number;
}

export function hoursProgress({ creditedMinutes, requiredMinutes, workdaysLeft }: HoursProgressInput): HoursProgress {
  const remainingMinutes = Math.max(requiredMinutes - creditedMinutes, 0);
  const percent = requiredMinutes > 0 ? Math.min(100, Math.floor((creditedMinutes / requiredMinutes) * 100)) : 100;
  const pacePerWorkdayMinutes =
    workdaysLeft && workdaysLeft > 0 && remainingMinutes > 0
      ? Math.ceil(remainingMinutes / workdaysLeft / 5) * 5
      : undefined;
  return { percent, remainingMinutes, pacePerWorkdayMinutes };
}

/** Behind pace by at least this much is flagged for HR: one full workday (confirm with HR). */
export const PACE_ALERT_MINUTES = 8 * 60;

/**
 * HR's pace column. The engine supplies credited minus expected-by-today;
 * this rounds it to whole hours ("−41h") and flags a full workday behind.
 */
export function paceStatus(deltaMinutes: number): { label: string; alert: boolean } {
  const hoursBehind = Math.round(-deltaMinutes / 60);
  if (hoursBehind <= 0) return { label: "On track", alert: false };
  return { label: `−${hoursBehind}h`, alert: -deltaMinutes >= PACE_ALERT_MINUTES };
}

/**
 * Credited minus expected by today, with the required hours spread evenly over
 * the internship's workdays. Null without an end date: there is no pace to keep.
 */
export function paceDeltaMinutes(input: {
  creditedMinutes: number;
  requiredMinutes: number;
  startIso: string;
  endIso: string | null;
  todayIso: string;
  workdays?: readonly number[];
  holidayDates?: ReadonlySet<string>;
}): number | null {
  const { creditedMinutes, requiredMinutes, startIso, endIso, todayIso, workdays, holidayDates } = input;
  if (!endIso) return null;
  const totalWorkdays = Math.max(
    1,
    workdaysBetween(startIso, endIso >= startIso ? endIso : startIso, workdays, holidayDates),
  );
  const elapsedWorkdays = startIso <= todayIso ? workdaysBetween(startIso, todayIso, workdays, holidayDates) : 0;
  const expectedMinutes = Math.round((requiredMinutes * Math.min(elapsedWorkdays, totalWorkdays)) / totalWorkdays);
  return creditedMinutes - expectedMinutes;
}

/** Rows shown in each Hours progress tab on the Overview. */
export const HOURS_ROWS_SHOWN = 4;

/** Behind pace: furthest behind first. Interns with no end date have no pace and are left out. */
export function behindPaceRows(rows: readonly HoursRowVM[]): HoursRowVM[] {
  return rows
    .filter((row) => row.paceDeltaMinutes !== null)
    .sort((a, b) => a.paceDeltaMinutes! - b.paceDeltaMinutes!)
    .slice(0, HOURS_ROWS_SHOWN);
}

/** Finishing soon: nearest end date first. Interns with no end date are left out. */
export function finishingSoonRows(rows: readonly HoursRowVM[]): HoursRowVM[] {
  return rows
    .filter((row) => row.endDateIso !== null)
    .sort((a, b) => a.endDateIso!.localeCompare(b.endDateIso!))
    .slice(0, HOURS_ROWS_SHOWN);
}
