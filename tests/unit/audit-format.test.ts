import { describe, expect, it } from "vitest";

import {
  buildAuditDetail,
  formatAuditAction,
  formatAuditFieldLabel,
  formatAuditFieldValue,
  formatAuditResourceType,
  summarizeAuditChange,
} from "@/lib/ui/audit-format";

describe("formatAuditAction", () => {
  it("maps known dot-case actions to plain English", () => {
    expect(formatAuditAction("account.intern_provisioned")).toBe("Added intern");
    expect(formatAuditAction("account.password_reset")).toBe("Sent password reset link");
    expect(formatAuditAction("attendance.session_held_overnight")).toBe("Held overnight attendance");
    expect(formatAuditAction("attendance.scan_flag_checked")).toBe("Marked flagged scan checked");
    expect(formatAuditAction("correction.submitted")).toBe("Submitted correction");
    expect(formatAuditAction("review.approve")).toBe("Approved correction");
    expect(formatAuditAction("review.reject")).toBe("Rejected correction");
    expect(formatAuditAction("review.needs_info")).toBe("Asked for more info");
    expect(formatAuditAction("office.settings_updated")).toBe("Changed office settings");
    expect(formatAuditAction("policy.published")).toBe("Published policy");
    expect(formatAuditAction("checkpoint.rotated_all")).toBe("Rotated all QR codes");
    expect(formatAuditAction("dtr.exported")).toBe("Exported DTR CSV");
    expect(formatAuditAction("intern.deleted")).toBe("Deleted intern");
    expect(formatAuditAction("system.bootstrap")).toBe("Initial office setup");
  });

  it("formats unknown dot-case actions cleanly without raw dots or underscores", () => {
    expect(formatAuditAction("custom_domain.action_happened")).toBe("Custom domain action happened");
    expect(formatAuditAction("office.updated")).toBe("Office updated");
  });
});

describe("formatAuditResourceType", () => {
  it("maps table names to plain nouns", () => {
    expect(formatAuditResourceType("correction_request")).toBe("Correction");
    expect(formatAuditResourceType("attendance_session")).toBe("Attendance");
    expect(formatAuditResourceType("attendance_scan")).toBe("Scan");
    expect(formatAuditResourceType("office")).toBe("Office");
    expect(formatAuditResourceType("qr_checkpoint")).toBe("QR poster");
    expect(formatAuditResourceType("attendance_policy_version")).toBe("Policy");
    expect(formatAuditResourceType("policy_version")).toBe("Policy");
    expect(formatAuditResourceType("department")).toBe("Department");
    expect(formatAuditResourceType("internship")).toBe("Intern");
    expect(formatAuditResourceType("user")).toBe("Account");
    expect(formatAuditResourceType("report")).toBe("DTR report");
  });

  it("formats unknown resource types cleanly", () => {
    expect(formatAuditResourceType("custom_table")).toBe("Custom table");
  });
});

describe("formatAuditFieldLabel and formatAuditFieldValue", () => {
  it("turns camelCase field names into plain English labels", () => {
    expect(formatAuditFieldLabel("effectiveTimeInUtc")).toBe("Time in");
    expect(formatAuditFieldLabel("effectiveTimeOutUtc")).toBe("Time out");
    expect(formatAuditFieldLabel("creditedMinutes")).toBe("Credited hours");
    expect(formatAuditFieldLabel("requiredMinutes")).toBe("Required hours");
    expect(formatAuditFieldLabel("geofenceRadiusMeters")).toBe("Accept radius");
    expect(formatAuditFieldLabel("maxAccuracyMeters")).toBe("Max GPS margin of error");
    expect(formatAuditFieldLabel("allowedNetworks")).toBe("Office Wi-Fi");
    expect(formatAuditFieldLabel("status")).toBe("Status");
    expect(formatAuditFieldLabel("someCustomFlag")).toBe("Some custom flag");
  });

  it("formats timestamps, durations, booleans, arrays, and enums cleanly", () => {
    expect(formatAuditFieldValue("effectiveTimeInUtc", "2026-10-15T01:04:00.000Z", "Asia/Manila")).toBe("Oct 15 · 09:04");
    expect(formatAuditFieldValue("effectiveTimeOutUtc", null, "Asia/Manila")).toBe("none");
    expect(formatAuditFieldValue("creditedMinutes", 455, "Asia/Manila")).toBe("7h 35m");
    expect(formatAuditFieldValue("geofenceRadiusMeters", 60, "Asia/Manila")).toBe("60 m");
    expect(formatAuditFieldValue("active", true, "Asia/Manila")).toBe("Yes");
    expect(formatAuditFieldValue("active", false, "Asia/Manila")).toBe("No");
    expect(formatAuditFieldValue("allowedNetworks", [], "Asia/Manila")).toBe("None");
    expect(formatAuditFieldValue("allowedNetworks", ["203.0.113.7", "198.51.100.0/24"], "Asia/Manila")).toBe(
      "203.0.113.7, 198.51.100.0/24",
    );
    expect(formatAuditFieldValue("status", "NEEDS_INFO", "Asia/Manila")).toBe("Waiting on intern");
    expect(formatAuditFieldValue("reasonCategory", "MISSED_CLOCK_OUT", "Asia/Manila")).toBe("Missed Time out");
    expect(formatAuditFieldValue("action", "TIME_IN", "Asia/Manila")).toBe("Time in");
  });
});

describe("summarizeAuditChange and buildAuditDetail", () => {
  it("uses summary when present and otherwise formats plain key/value pairs", () => {
    expect(
      summarizeAuditChange(null, { summary: "Approved correction for Ana Reyes", status: "APPROVED" }, "review.approve"),
    ).toBe("Approved correction for Ana Reyes");

    expect(
      summarizeAuditChange(
        null,
        { geofenceRadiusMeters: 60, maxAccuracyMeters: 25 },
        "office.settings_updated",
        "Asia/Manila",
      ),
    ).toBe("Accept radius: 60 m · Max GPS margin of error: 25 m");

    expect(summarizeAuditChange(null, null, "office.settings_updated", "Asia/Manila")).toBe("Changed office settings");
  });

  it("builds before/after detail rows with plain labels, formatted values, and Reference instead of Correlation ID", () => {
    const detail = buildAuditDetail(
      { effectiveTimeInUtc: null, status: "PENDING", geofenceRadiusMeters: 50 },
      { effectiveTimeInUtc: "2026-10-15T01:10:00.000Z", status: "APPROVED", geofenceRadiusMeters: 60 },
      "corr-ref-1234",
      "Asia/Manila",
    );

    expect(detail).toEqual({
      rows: [
        { label: "Time in", before: "none", after: "Oct 15 · 09:10" },
        { label: "Status", before: "Pending", after: "Approved" },
        { label: "Accept radius", before: "50 m", after: "60 m" },
      ],
      facts: [{ label: "Reference", value: "corr-ref-1234" }],
    });
  });
});
