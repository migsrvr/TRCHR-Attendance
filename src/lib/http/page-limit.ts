export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 200;

/** A page size from a query value: whole numbers from 1 to 200, 50 when missing or not a number. */
export function pageLimit(value: string | number | null | undefined): number {
  const n = typeof value === "string" ? (value.trim() === "" ? Number.NaN : Number(value)) : (value ?? Number.NaN);
  if (!Number.isFinite(n)) return DEFAULT_PAGE_LIMIT;
  return Math.min(Math.max(Math.trunc(n), 1), MAX_PAGE_LIMIT);
}
