import { describe, expect, it } from "vitest";

import { policyRulesToAttendancePolicy, policyStartProblem, validatePolicy, type PolicyRules } from "@/lib/ui/policy";

const RULES: PolicyRules = {
  workdays: [1, 2, 3, 4, 5],
  start: "09:00",
  end: "18:00",
  breakMinutes: 60,
  breakWindow: { start: "12:00", end: "14:00" },
  gapCountsTowardBreak: true,
  capMinutes: 480,
  rounding: "none",
};

describe("policy rules", () => {
  it("does not throw on an empty or unreadable time, and names the field", () => {
    expect(() => validatePolicy({ ...RULES, start: "" })).not.toThrow();
    expect(validatePolicy({ ...RULES, start: "" })).toEqual({ schedule: "Enter a start and end time." });
    expect(validatePolicy({ ...RULES, end: "25:99" })).toEqual({ schedule: "Enter a start and end time." });
    expect(validatePolicy({ ...RULES, breakWindow: { start: "12:00", end: "" } })).toEqual({
      breakWindow: "Enter the break window times.",
    });
  });

  it("accepts 24:00 as the end of the day, but not as a start", () => {
    expect(validatePolicy({ ...RULES, end: "24:00" })).toEqual({});
    expect(validatePolicy({ ...RULES, breakWindow: { start: "12:00", end: "24:00" } })).toEqual({});
    expect(validatePolicy({ ...RULES, start: "24:00", end: "24:00" })).toEqual({ schedule: "Enter a start and end time." });
    expect(policyRulesToAttendancePolicy({ ...RULES, end: "24:00" }).scheduleRules).toEqual([
      { startMinutes: 540, endMinutes: 1440 },
    ]);
  });

  it("wants a start date from tomorrow on", () => {
    expect(policyStartProblem("2026-12-10", "2026-12-09")).toBeNull();
    expect(policyStartProblem("2026-12-09", "2026-12-09")).toBe("Pick a date from tomorrow on.");
    expect(policyStartProblem("2026-12-01", "2026-12-09")).toBe("Pick a date from tomorrow on.");
    expect(policyStartProblem("", "2026-12-09")).toBe("Pick the date it applies from.");
  });
});
