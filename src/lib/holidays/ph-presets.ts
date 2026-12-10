/**
 * Philippine nationwide holiday presets and shared holiday type labels.
 *
 * Dates are full-day calendar dates ("YYYY-MM-DD"). Movable Holy Week dates are
 * derived via the anonymous Gregorian (Meeus/Jones/Butcher) Easter algorithm;
 * National Heroes Day is the last Monday of August.
 */

export type HolidayTypeValue = "REGULAR" | "SPECIAL_NON_WORKING" | "OFFICE_CLOSURE";

export const HOLIDAY_TYPES: readonly HolidayTypeValue[] = [
  "REGULAR",
  "SPECIAL_NON_WORKING",
  "OFFICE_CLOSURE",
] as const;

export const HOLIDAY_TYPE_LABELS: Record<HolidayTypeValue, string> = {
  REGULAR: "Regular holiday",
  SPECIAL_NON_WORKING: "Special non-working day",
  OFFICE_CLOSURE: "Office closure",
};

export interface PhHolidayPreset {
  readonly date: string;
  readonly name: string;
  readonly type: HolidayTypeValue;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatUtcIso(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function shiftUtcDays(year: number, month: number, day: number, deltaDays: number): string {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatUtcIso(d);
}

/** Anonymous Gregorian (Meeus/Jones/Butcher) algorithm for Easter Sunday. */
function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/** Last Monday of August (National Heroes Day). */
function lastMondayOfAugust(year: number): string {
  const aug31 = new Date(Date.UTC(year, 7, 31));
  const dow = aug31.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const offsetToMonday = (dow + 6) % 7;
  return `${year}-08-${pad2(31 - offsetToMonday)}`;
}

/**
 * Standard Philippine nationwide holidays for `year`, sorted chronologically by
 * `date` ("YYYY-MM-DD"). If two holidays ever fall on the same date (e.g., Araw
 * ng Kagitingan coinciding with Holy Week), they are merged into a single entry
 * with `REGULAR` precedence so `(office_id, date)` stays unique.
 */
export function getPhHolidayPresets(year: number): PhHolidayPreset[] {
  const easter = easterSunday(year);

  const raw: PhHolidayPreset[] = [
    // Fixed Regular
    { date: `${year}-01-01`, name: "New Year's Day", type: "REGULAR" },
    { date: `${year}-04-09`, name: "Araw ng Kagitingan", type: "REGULAR" },
    { date: `${year}-05-01`, name: "Labor Day", type: "REGULAR" },
    { date: `${year}-06-12`, name: "Independence Day", type: "REGULAR" },
    { date: `${year}-11-30`, name: "Bonifacio Day", type: "REGULAR" },
    { date: `${year}-12-25`, name: "Christmas Day", type: "REGULAR" },
    { date: `${year}-12-30`, name: "Rizal Day", type: "REGULAR" },
    // Movable Regular
    { date: shiftUtcDays(year, easter.month, easter.day, -3), name: "Maundy Thursday", type: "REGULAR" },
    { date: shiftUtcDays(year, easter.month, easter.day, -2), name: "Good Friday", type: "REGULAR" },
    { date: lastMondayOfAugust(year), name: "National Heroes Day", type: "REGULAR" },
    // Standard Special Non-Working
    { date: shiftUtcDays(year, easter.month, easter.day, -1), name: "Black Saturday", type: "SPECIAL_NON_WORKING" },
    { date: `${year}-08-21`, name: "Ninoy Aquino Day", type: "SPECIAL_NON_WORKING" },
    { date: `${year}-11-01`, name: "All Saints' Day", type: "SPECIAL_NON_WORKING" },
    { date: `${year}-11-02`, name: "All Souls' Day", type: "SPECIAL_NON_WORKING" },
    { date: `${year}-12-08`, name: "Feast of the Immaculate Conception", type: "SPECIAL_NON_WORKING" },
    { date: `${year}-12-24`, name: "Christmas Eve", type: "SPECIAL_NON_WORKING" },
    { date: `${year}-12-31`, name: "Last Day of the Year", type: "SPECIAL_NON_WORKING" },
  ];

  const byDate = new Map<string, PhHolidayPreset>();
  for (const item of raw) {
    const existing = byDate.get(item.date);
    if (!existing) {
      byDate.set(item.date, item);
    } else {
      byDate.set(item.date, {
        date: item.date,
        name: `${existing.name} / ${item.name}`,
        type: existing.type === "REGULAR" || item.type === "REGULAR" ? "REGULAR" : existing.type,
      });
    }
  }

  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
