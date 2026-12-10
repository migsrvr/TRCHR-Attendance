/**
 * Formats an AttendanceRevision's before/after JSON snapshots into readable
 * office-local times for the HR attendance session drawer.
 */

import { formatAuditFieldLabel, formatAuditFieldValue } from "@/lib/ui/audit-format";
import { formatClock } from "@/lib/ui/format";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function formatUtcClock(value: unknown, timeZone: string): string {
  if (value === null || value === undefined || value === "") return "Not recorded";
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return formatClock(parsed, timeZone);
    return value;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatClock(value, timeZone);
  }
  return String(value);
}

export function formatSessionRevision(
  beforeValues: unknown,
  afterValues: unknown,
  timeZone = "Asia/Manila",
): { before: string; after: string } {
  const before = asRecord(beforeValues);
  const after = asRecord(afterValues);

  if (!before && !after) {
    return { before: "Not recorded", after: "Updated" };
  }

  const beforeIn = formatUtcClock(before?.effectiveTimeInUtc, timeZone);
  const afterIn = formatUtcClock(after?.effectiveTimeInUtc, timeZone);
  const beforeOut = formatUtcClock(before?.effectiveTimeOutUtc, timeZone);
  const afterOut = formatUtcClock(after?.effectiveTimeOutUtc, timeZone);

  const inChanged = beforeIn !== afterIn;
  const outChanged = beforeOut !== afterOut;

  if (inChanged && outChanged) {
    const beforeLabel =
      beforeIn === "Not recorded" && beforeOut === "Not recorded" ? "Not recorded" : `${beforeIn} – ${beforeOut}`;
    return {
      before: beforeLabel,
      after: `${afterIn} – ${afterOut}`,
    };
  }

  if (inChanged) {
    return {
      before: `Time in: ${beforeIn}`,
      after: afterIn,
    };
  }

  if (outChanged) {
    return {
      before: `Time out: ${beforeOut}`,
      after: afterOut,
    };
  }

  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])).filter(
    (key) => key !== "version" && key !== "effectiveTimeInUtc" && key !== "effectiveTimeOutUtc",
  );
  const changed = keys
    .map((key) => ({
      label: formatAuditFieldLabel(key),
      before: formatAuditFieldValue(key, before?.[key], timeZone),
      after: formatAuditFieldValue(key, after?.[key], timeZone),
    }))
    .filter((entry) => entry.before !== entry.after);

  if (changed.length === 1) {
    const [only] = changed;
    return {
      before: `${only!.label}: ${only!.before}`,
      after: only!.after,
    };
  }

  if (changed.length > 1) {
    return {
      before: changed.map((c) => `${c.label}: ${c.before}`).join(" · "),
      after: changed.map((c) => `${c.label}: ${c.after}`).join(" · "),
    };
  }

  return { before: "Unchanged", after: "Unchanged" };
}
