/**
 * Allowed office geofence settings. The one place for these limits: the HR
 * form, the API route, the offices module and the database seed all use it.
 */

export const OFFICE_RADIUS_LIMITS = { min: 10, max: 500 } as const;
export const OFFICE_ACCURACY_LIMITS = { min: 5, max: 100 } as const;

export type OfficeLimitProblem = "radius" | "accuracy" | "accuracy-not-below-radius";

function within(value: number, limits: { min: number; max: number }): boolean {
  return Number.isInteger(value) && value >= limits.min && value <= limits.max;
}

/** What is wrong with a radius and accuracy limit, or null when both are allowed. */
export function officeLimitProblem(radiusM: number, maxAccuracyM: number): OfficeLimitProblem | null {
  if (!within(radiusM, OFFICE_RADIUS_LIMITS)) return "radius";
  if (!within(maxAccuracyM, OFFICE_ACCURACY_LIMITS)) return "accuracy";
  // Otherwise no scan could ever pass.
  if (maxAccuracyM >= radiusM) return "accuracy-not-below-radius";
  return null;
}
