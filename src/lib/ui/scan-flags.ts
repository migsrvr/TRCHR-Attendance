/**
 * Plain wording for what a scan's stored validation flags mean, for HR
 * screens. The one place that turns `attendance_scan.validation_flags` into
 * text, so the profile, attendance drawer and correction review agree.
 */

type ScanStatus = "ACCEPTED" | "REJECTED" | "UNCERTAIN";

const REFUSAL_LABELS: Record<string, string> = {
  OUTSIDE_GEOFENCE: "Outside office area",
  LOCATION_UNCERTAIN: "Location not precise enough",
  LOCATION_SPOOF_SUSPECTED: "Location looked faked",
  LOCATION_PRE_INTENT: "Old location",
  LOCATION_STALE: "Old location",
  PHOTO_BLANK_FRAME: "Photo problem",
  PHOTO_TAMPERED: "Photo problem",
  PHOTO_EVIDENCE_REQUIRED: "Photo problem",
};

function asFlags(flags: unknown): Record<string, unknown> {
  return flags && typeof flags === "object" && !Array.isArray(flags) ? (flags as Record<string, unknown>) : {};
}

/** Why a scan was refused, or undefined for an accepted scan. */
export function scanRefusalLabel(status: ScanStatus, flags: unknown): string | undefined {
  if (status === "ACCEPTED") return undefined;
  const code = asFlags(flags).code;
  if (typeof code === "string" && REFUSAL_LABELS[code]) return REFUSAL_LABELS[code];
  return status === "UNCERTAIN" ? REFUSAL_LABELS.LOCATION_UNCERTAIN : "Refused";
}

/** Warnings on a scan that HR should look at. */
export function scanWarningLabels(flags: unknown): string[] {
  const f = asFlags(flags);
  const warnings: string[] = [];
  if (f.offNetwork === true) warnings.push("Not on office Wi-Fi");
  if (typeof f.triesBeforeSuccess === "number" && f.triesBeforeSuccess > 0) {
    warnings.push(`${f.triesBeforeSuccess} refused ${f.triesBeforeSuccess === 1 ? "try" : "tries"} first`);
  }
  if (f.sharedDeviceWarning === true) {
    warnings.push(
      typeof f.sharedWithInternName === "string"
        ? `Same phone used by ${f.sharedWithInternName} within 12 hours`
        : "Same phone used by another intern within 12 hours",
    );
  }
  if (Array.isArray(f.gpsWarnings) && f.gpsWarnings.includes("ZERO_JITTER_COORDINATES")) {
    warnings.push("Exact same GPS pin as before (possible fake GPS)");
  }
  return warnings;
}
