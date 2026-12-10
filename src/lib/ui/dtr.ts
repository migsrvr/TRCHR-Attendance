/**
 * Daily time record periods and scope. Office dates are "YYYY-MM-DD" in the
 * office time zone; date math here is calendar-only (UTC noon), never local.
 */

import type { HolidayTypeValue } from "@/lib/holidays/ph-presets";

export interface HolidayEntry {
  readonly date: string;
  readonly name: string;
  readonly type: HolidayTypeValue;
}

/** Presets are worked out from today in the office time zone; custom uses From and To. */
export type DtrPeriod = "month_to_date" | "month" | "last_month" | "custom";
export type DtrPreset = Exclude<DtrPeriod, "custom">;

export const DTR_PRESETS: readonly DtrPreset[] = ["month_to_date", "month", "last_month"];

export type DtrSubject = { kind: "intern"; id: string } | { kind: "department"; name: string };

export interface DtrScope {
  subject: DtrSubject;
  period: DtrPeriod;
  from: string;
  to: string;
  /** Multiple sessions in a day each get a line; otherwise first in to last out. */
  eachSession: boolean;
  includePending: boolean;
  includeRaw: boolean;
}

export const MAX_RANGE_DAYS = 62;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const date = (iso: string) => new Date(`${iso}T12:00:00Z`);
const iso = (value: Date) => value.toISOString().slice(0, 10);

export function addDays(isoDate: string, days: number): string {
  const value = date(isoDate);
  value.setUTCDate(value.getUTCDate() + days);
  return iso(value);
}

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthOf(isoDate: string): { from: string; to: string } {
  const [year, month] = isoDate.split("-").map(Number) as [number, number];
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return { from: `${prefix}-01`, to: `${prefix}-${String(lastDayOfMonth(year, month)).padStart(2, "0")}` };
}

/** The dates a preset covers on `todayIso`. */
export function periodRange(period: DtrPreset, todayIso: string): { from: string; to: string } {
  const month = monthOf(todayIso);
  if (period === "month_to_date") return { from: month.from, to: todayIso };
  if (period === "month") return month;
  return monthOf(addDays(month.from, -1));
}

/** What HR sees on opening the report: this month up to and including today. */
export function defaultPeriod(todayIso: string): { period: "month_to_date"; from: string; to: string } {
  return { period: "month_to_date", ...periodRange("month_to_date", todayIso) };
}

/** Old links used the 1st–15th or 16th–end of the month in `from`. */
function legacyHalf(half: "first" | "second", anchorIso: string): { from: string; to: string } {
  const month = monthOf(anchorIso);
  return half === "first" ? { from: month.from, to: `${month.from.slice(0, 8)}15` } : { from: `${month.from.slice(0, 8)}16`, to: month.to };
}

export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let current = from; current <= to; current = addDays(current, 1)) dates.push(current);
  return dates;
}

/** Monday to Friday, used when no policy says otherwise (0 = Sunday). */
export const DEFAULT_WORKDAYS: readonly number[] = [1, 2, 3, 4, 5];

/** True for a day that is not one of the policy's workdays. */
export const isWeekend = (isoDate: string, workdays: readonly number[] = DEFAULT_WORKDAYS) =>
  !workdays.includes(date(isoDate).getUTCDay());

/** True when `isoDate` is a scheduled policy workday and not an office holiday. */
export function isWorkday(
  isoDate: string,
  workdays: readonly number[] = DEFAULT_WORKDAYS,
  holidayDates?: ReadonlySet<string>,
): boolean {
  return !isWeekend(isoDate, workdays) && !holidayDates?.has(isoDate);
}

export function workdaysBetween(
  from: string,
  to: string,
  workdays: readonly number[] = DEFAULT_WORKDAYS,
  holidayDates?: ReadonlySet<string>,
): number {
  return datesBetween(from, to).filter((day) => isWorkday(day, workdays, holidayDates)).length;
}

/** Internship dates as office dates; no end date means it is still running. */
export interface InternshipDates {
  startIso: string;
  endIso: string | null;
}

/**
 * The days of a range that count: from the later of the range start and the
 * internship start, to the earliest of the range end, the internship end and
 * today. Null when no day is left.
 */
export function countedRange(
  from: string,
  to: string,
  todayIso: string,
  internship?: InternshipDates,
): { from: string; to: string } | null {
  const start = internship && internship.startIso > from ? internship.startIso : from;
  let end = to > todayIso ? todayIso : to;
  if (internship?.endIso && internship.endIso < end) end = internship.endIso;
  return start <= end ? { from: start, to: end } : null;
}

/** Workdays in the range that have started (and fall inside the internship, if given). */
export function workdaysSoFar(
  from: string,
  to: string,
  todayIso: string,
  workdays: readonly number[] = DEFAULT_WORKDAYS,
  internship?: InternshipDates,
  holidayDates?: ReadonlySet<string>,
): number {
  const range = countedRange(from, to, todayIso, internship);
  return range ? workdaysBetween(range.from, range.to, workdays, holidayDates) : 0;
}

export function validateRange(from: string, to: string): string | null {
  if (!ISO.test(from) || !ISO.test(to)) return "Choose both dates.";
  if (to < from) return "The end date is before the start date. Pick a To date on or after From.";
  if (datesBetween(from, to).length > MAX_RANGE_DAYS) return `Keep a custom range to ${MAX_RANGE_DAYS} days or less.`;
  return null;
}

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

/** "Oct 1–15, 2026", "Oct 16 – Nov 3, 2026", "Dec 16, 2026 – Jan 5, 2027". */
export function formatRange(from: string, to: string): string {
  const [fy, , fd] = from.split("-").map(Number) as [number, number, number];
  const [ty, , td] = to.split("-").map(Number) as [number, number, number];
  const fm = MONTH.format(date(from));
  const tm = MONTH.format(date(to));
  if (fy !== ty) return `${fm} ${fd}, ${fy} – ${tm} ${td}, ${ty}`;
  if (fm !== tm) return `${fm} ${fd} – ${tm} ${td}, ${fy}`;
  return fd === td ? `${fm} ${fd}, ${fy}` : `${fm} ${fd}–${td}, ${fy}`;
}

type Params = Record<string, string | undefined>;

/**
 * The scope from the report URL. `options=1` marks a submitted form, so an
 * unchecked box (absent from the URL) means off; on first load the defaults
 * (each session on its own line, pending items included) are on.
 */
export function parseDtrScope(
  params: Params,
  defaults: { todayIso: string; defaultInternId: string },
): { scope: DtrScope; error: string | null } {
  const subjectParam = params.subject ?? "";
  const subject: DtrSubject = subjectParam.startsWith("department:")
    ? { kind: "department", name: subjectParam.slice("department:".length) }
    : { kind: "intern", id: subjectParam || defaults.defaultInternId };

  const submitted = params.options === "1";
  const base = {
    subject,
    eachSession: submitted ? params.each === "1" : true,
    includePending: submitted ? params.pending === "1" : true,
    includeRaw: params.raw === "1",
  };

  const fallback = defaultPeriod(defaults.todayIso);
  if (params.period === "first" || params.period === "second") {
    const anchor = params.from && ISO.test(params.from) ? params.from : defaults.todayIso;
    return { scope: { ...base, period: "custom", ...legacyHalf(params.period, anchor) }, error: null };
  }
  if (params.period === "custom") {
    const from = params.from && ISO.test(params.from) ? params.from : fallback.from;
    const to = params.to && ISO.test(params.to) ? params.to : fallback.to;
    return { scope: { ...base, period: "custom", from, to }, error: validateRange(from, to) };
  }
  const preset = DTR_PRESETS.find((value) => value === params.period);
  if (preset) return { scope: { ...base, period: preset, ...periodRange(preset, defaults.todayIso) }, error: null };
  return { scope: { ...base, ...fallback }, error: null };
}

/** The report URL for a scope (also used by the CSV export link). */
export function dtrSearch(scope: DtrScope): string {
  const search = new URLSearchParams();
  search.set("subject", scope.subject.kind === "intern" ? scope.subject.id : `department:${scope.subject.name}`);
  search.set("period", scope.period);
  if (scope.period === "custom") {
    search.set("from", scope.from);
    search.set("to", scope.to);
  }
  search.set("options", "1");
  if (scope.eachSession) search.set("each", "1");
  if (scope.includePending) search.set("pending", "1");
  if (scope.includeRaw) search.set("raw", "1");
  return search.toString();
}
