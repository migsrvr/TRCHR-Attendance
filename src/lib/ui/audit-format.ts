/**
 * Plain-English formatters for HR Audit Log rows, resource types, field names,
 * and before/after values. Keeps raw dot-case action codes, database table
 * names, and camelCase keys out of user-facing screens.
 */

import { formatClock, formatDuration, formatShortDate, officeDateIso } from "@/lib/ui/format";
import type { AuditEntryVM } from "@/lib/ui/view-models";

const ACTION_LABELS: Record<string, string> = {
  "account.intern_provisioned": "Added intern",
  "account.activated": "Account activated",
  "account.password_changed": "Password changed",
  "account.password_reset": "Sent password reset link",
  "account.setup_link_resent": "Resent setup link",
  "account.sessions_revoked": "Signed out all devices",
  "account.disabled": "Disabled account",
  "account.enabled": "Re-enabled account",
  "account.intern_identity_updated": "Updated intern details",
  "intern.deleted": "Deleted intern",
  "internship.updated": "Updated internship",
  "department.created": "Added department",
  "department.renamed": "Renamed department",
  "department.reactivated": "Reactivated department",
  "department.deactivated": "Deactivated department",
  "hr_user.invited": "Invited staff user",
  "hr_user.setup_link_resent": "Resent staff setup link",
  "hr_user.sessions_revoked": "Signed out staff user",
  "hr_user.status_changed": "Changed staff account status",
  "attendance.scan_accepted": "Saved scan",
  "attendance.session_held_overnight": "Held overnight attendance",
  "attendance.correction_requested": "Asked for correction",
  "attendance.scan_flag_checked": "Marked flagged scan checked",
  "correction.submitted": "Submitted correction",
  "correction.replaced": "Replaced correction",
  "correction.comment_added": "Added correction comment",
  "review.approve": "Approved correction",
  "review.reject": "Rejected correction",
  "review.needs_info": "Asked for more info",
  "review.jev_retried": "Retried suggested reading",
  "office.settings_updated": "Changed office settings",
  "holiday.created": "Added holiday",
  "holiday.updated": "Updated holiday",
  "holiday.deleted": "Deleted holiday",
  "holiday.presets_loaded": "Loaded PH holidays",
  "policy.draft_created": "Created policy draft",
  "policy.draft_saved": "Saved policy draft",
  "policy.published": "Published policy",
  "checkpoint.created": "Added QR checkpoint",
  "checkpoint.rotated": "Rotated QR code",
  "checkpoint.revoked": "Revoked QR checkpoint",
  "checkpoint.rotated_all": "Rotated all QR codes",
  "dtr.exported": "Exported DTR CSV",
  "system.bootstrap": "Initial office setup",
};

const RESOURCE_LABELS: Record<string, string> = {
  correction_request: "Correction",
  hr_review: "Correction",
  attendance_session: "Attendance",
  attendance_scan: "Scan",
  office: "Office",
  holiday: "Holiday",
  qr_checkpoint: "QR poster",
  attendance_policy_version: "Policy",
  policy_version: "Policy",
  policy: "Policy",
  department: "Department",
  internship: "Intern",
  user: "Account",
  report: "DTR report",
};

const FIELD_LABELS: Record<string, string> = {
  effectiveTimeInUtc: "Time in",
  effectiveTimeOutUtc: "Time out",
  creditedMinutes: "Credited hours",
  requiredMinutes: "Required hours",
  status: "Status",
  name: "Name",
  email: "Email",
  role: "Role",
  active: "Active",
  departmentName: "Department",
  departmentId: "Department",
  internshipId: "Internship",
  startDate: "Start date",
  endDate: "End date",
  attendanceDate: "Attendance date",
  reasonCategory: "Reason",
  previousRequestId: "Previous request",
  requestVersion: "Request version",
  sessionVersion: "Attendance version",
  attendanceVersion: "Record version",
  action: "Action",
  crossMidnight: "Crossed midnight",
  sessionsEnded: "Devices signed out",
  privacyNoticeVersion: "Privacy notice",
  geofenceRadiusMeters: "Accept radius",
  maxAccuracyMeters: "Max GPS margin of error",
  timezone: "Time zone",
  allowedNetworks: "Office Wi-Fi",
  configVersion: "Settings version",
  pinMoved: "Office pin moved",
  version: "Version",
  copiedFromVersion: "Copied from",
  effectiveFromIso: "Applies from",
  credentialVersion: "Code version",
  expiresAtUtc: "Expires",
  expiresIso: "Expires",
  revokedIso: "Revoked",
  rotatedCount: "Codes rotated",
  checkpoints: "Checkpoints",
  subject: "Subject",
  from: "From",
  to: "To",
  contentHash: "File hash",
  officeName: "Office",
  departmentsCount: "Departments",
  date: "Date",
  type: "Type",
  year: "Year",
  added: "Added",
  skipped: "Skipped",
};

const STATUS_VALUES: Record<string, string> = {
  PENDING: "Pending",
  ACTIVE: "Active",
  DISABLED: "Disabled",
  COMPLETED: "Finished",
  CANCELLED: "Cancelled",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  NEEDS_INFO: "Waiting on intern",
  SUPERSEDED: "Replaced",
  DRAFT: "Draft",
  PUBLISHED: "Published",
  OPEN: "In office",
  COMPLETE: "Complete",
  REVIEW: "Held for review",
  VOID: "Cancelled",
};

const ENUM_VALUES: Record<string, string> = {
  TIME_IN: "Time in",
  TIME_OUT: "Time out",
  MISSED_CLOCK_OUT: "Missed Time out",
  MISSED_CLOCK_IN: "Missed Time in",
  TECHNICAL_ISSUE: "Scan or GPS problem",
  WRONG_ACTION: "Scanned wrong code",
  OTHER: "Other",
  REGULAR: "Regular holiday",
  SPECIAL_NON_WORKING: "Special non-working day",
  OFFICE_CLOSURE: "Office closure",
};

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const MINUTE_KEYS = new Set(["creditedMinutes", "requiredMinutes"]);
const METER_KEYS = new Set(["geofenceRadiusMeters", "maxAccuracyMeters"]);

function sentenceCase(raw: string): string {
  const words = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._-]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : raw;
}

export function formatAuditAction(action: string): string {
  return ACTION_LABELS[action] ?? sentenceCase(action);
}

export function formatAuditResourceType(resourceType: string): string {
  return RESOURCE_LABELS[resourceType] ?? sentenceCase(resourceType);
}

export function formatAuditFieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? sentenceCase(key);
}

export function formatAuditFieldValue(key: string, value: unknown, timeZone = "Asia/Manila"): string {
  if (value === null || value === undefined) return "none";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (MINUTE_KEYS.has(key)) return formatDuration(value);
    if (METER_KEYS.has(key)) return `${value} m`;
    return String(value);
  }
  if (typeof value === "string") {
    if (key === "status" && STATUS_VALUES[value]) return STATUS_VALUES[value];
    if (ENUM_VALUES[value]) return ENUM_VALUES[value];
    if (ISO_TIMESTAMP.test(value)) {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) {
        return `${formatShortDate(officeDateIso(parsed, timeZone))} · ${formatClock(parsed, timeZone)}`;
      }
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "None";
    return value.map((item) => formatAuditFieldValue(key, item, timeZone)).join(", ");
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "None";
    return entries.map(([k, v]) => `${formatAuditFieldLabel(k)}: ${formatAuditFieldValue(k, v, timeZone)}`).join(", ");
  }
  return String(value);
}

export function summarizeAuditChange(
  beforeValues: unknown,
  afterValues: unknown,
  action: string,
  timeZone = "Asia/Manila",
): string {
  const after = typeof afterValues === "object" && afterValues !== null ? (afterValues as Record<string, unknown>) : null;
  if (after && typeof after.summary === "string") return after.summary;
  if (after) {
    const pairs = Object.entries(after)
      .filter(([, v]) => v !== null && v !== undefined && (typeof v !== "object" || Array.isArray(v)))
      .slice(0, 3)
      .map(([k, v]) => `${formatAuditFieldLabel(k)}: ${formatAuditFieldValue(k, v, timeZone)}`);
    if (pairs.length > 0) return pairs.join(" · ");
  }
  const before = typeof beforeValues === "object" && beforeValues !== null ? (beforeValues as Record<string, unknown>) : null;
  if (before) {
    return `Updated ${Object.keys(before).slice(0, 3).map(formatAuditFieldLabel).join(", ")}`;
  }
  return formatAuditAction(action);
}

export function buildAuditDetail(
  beforeValues: unknown,
  afterValues: unknown,
  correlationId: string,
  timeZone = "Asia/Manila",
): AuditEntryVM["detail"] | undefined {
  const before = typeof beforeValues === "object" && beforeValues !== null ? (beforeValues as Record<string, unknown>) : null;
  const after = typeof afterValues === "object" && afterValues !== null ? (afterValues as Record<string, unknown>) : null;
  if (!before && !after) return undefined;
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]));
  const rows = keys
    .filter((key) => key !== "summary")
    .map((key) => ({
      label: formatAuditFieldLabel(key),
      before: before && key in before ? formatAuditFieldValue(key, before[key], timeZone) : "none",
      after: after && key in after ? formatAuditFieldValue(key, after[key], timeZone) : "none",
    }))
    .filter((row) => row.before !== row.after);

  if (rows.length === 0) return undefined;
  return {
    rows,
    facts: [{ label: "Reference", value: correlationId }],
  };
}
