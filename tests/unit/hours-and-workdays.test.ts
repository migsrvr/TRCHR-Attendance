/**
 * Hours, workdays and small display rules found by a live QA on production
 * (`fix/hours-and-workdays`).
 */

import { describe, expect, it } from "vitest";

import { pageLimit } from "@/lib/http/page-limit";
import { hrProposalLabel } from "@/lib/ui/correction-form";
import { countedRange, workdaysSoFar } from "@/lib/ui/dtr";
import { behindPaceRows, finishingSoonRows, paceDeltaMinutes } from "@/lib/ui/hours";
import { internTodayStatus } from "@/lib/ui/status";
import type { HoursRowVM } from "@/lib/ui/view-models";
import { correctionCreditGain, type CreditableSessionRow } from "@/modules/attendance/credit";

describe("hours pace", () => {
  const base = { creditedMinutes: 0, requiredMinutes: 29_160, startIso: "2026-12-07", todayIso: "2026-12-09" };

  it("has no pace without an end date", () => {
    expect(paceDeltaMinutes({ ...base, endIso: null })).toBeNull();
  });

  it("compares credited hours with an even share of the workdays so far", () => {
    // Dec 7–Dec 18 is 10 weekdays; 3 have started by Dec 9.
    expect(paceDeltaMinutes({ ...base, endIso: "2026-12-18", creditedMinutes: 600 })).toBe(600 - Math.round((29_160 * 3) / 10));
  });

  const row = (name: string, endDateIso: string | null, pace: number | null): HoursRowVM => ({
    internId: name,
    name,
    department: "IT",
    creditedMinutes: 0,
    requiredMinutes: 1,
    endDateIso,
    paceDeltaMinutes: pace,
  });

  it("leaves interns with no end date out of Behind pace and Finishing soon", () => {
    const rows = [row("open-ended", null, null), row("late", "2027-01-30", -900), row("soon", "2026-12-20", 30)];
    expect(behindPaceRows(rows).map((r) => r.name)).toEqual(["late", "soon"]);
    expect(finishingSoonRows(rows).map((r) => r.name)).toEqual(["soon", "late"]);
  });
});

describe("workdays inside the internship", () => {
  const weekdays = [1, 2, 3, 4, 5];

  it("starts at the internship start and stops at today", () => {
    // Started Mon Dec 7; "This month so far" on Wed Dec 9 has 3 workdays, not 7.
    expect(countedRange("2026-12-01", "2026-12-09", "2026-12-09", { startIso: "2026-12-07", endIso: null })).toEqual({
      from: "2026-12-07",
      to: "2026-12-09",
    });
    expect(workdaysSoFar("2026-12-01", "2026-12-09", "2026-12-09", weekdays, { startIso: "2026-12-07", endIso: null })).toBe(3);
  });

  it("stops at the internship end date", () => {
    expect(countedRange("2026-11-01", "2026-11-30", "2026-12-09", { startIso: "2026-01-05", endIso: "2026-11-13" })).toEqual({
      from: "2026-11-01",
      to: "2026-11-13",
    });
  });

  it("is empty when the range is outside the internship", () => {
    expect(countedRange("2026-11-01", "2026-11-30", "2026-12-09", { startIso: "2026-12-07", endIso: null })).toBeNull();
    expect(workdaysSoFar("2026-11-01", "2026-11-30", "2026-12-09", weekdays, { startIso: "2026-12-07", endIso: null })).toBe(0);
  });
});

describe("pending correction credit", () => {
  const policy = {
    version: 1,
    scheduleRules: { workdays: [1, 2, 3, 4, 5], windows: [{ startMinutes: 8 * 60, endMinutes: 19 * 60 }] },
    breakRules: [{ requiredBreakMinutes: 60, windowStartMinutes: 12 * 60, windowEndMinutes: 14 * 60, gapCountsTowardBreak: true }],
    creditRules: { roundingMode: "FLOOR", roundingUnitMinutes: 5, dailyCapMinutes: 480 },
  };
  // 09:00 and 17:00 in Manila (UTC+8) on Tue Dec 8.
  const nineAm = new Date("2026-12-08T01:00:00Z");
  const fivePm = new Date("2026-12-08T09:00:00Z");
  const threePm = new Date("2026-12-08T07:00:00Z");
  const session = (id: string, status: CreditableSessionRow["status"], out: Date | null): CreditableSessionRow & { id: string } => ({
    id,
    attendanceDateIso: "2026-12-08",
    status,
    effectiveTimeInUtc: nineAm,
    effectiveTimeOutUtc: out,
    timezoneSnapshot: "Asia/Manila",
    policyVersion: policy,
  });

  it("credits a missing day of 09:00–17:00 at 7h under the default policy", () => {
    const gain = correctionCreditGain({
      dateIso: "2026-12-08",
      timeZone: "Asia/Manila",
      daySessions: [],
      sessionId: null,
      proposedTimeInUtc: nineAm,
      proposedTimeOutUtc: fivePm,
      policyFor: () => policy,
    });
    expect(gain).toBe(7 * 60);
  });

  it("counts a missing Time out on a held session", () => {
    const gain = correctionCreditGain({
      dateIso: "2026-12-08",
      timeZone: "Asia/Manila",
      daySessions: [session("s1", "REVIEW", null)],
      sessionId: "s1",
      proposedTimeInUtc: null,
      proposedTimeOutUtc: fivePm,
      policyFor: () => policy,
    });
    expect(gain).toBe(7 * 60);
  });

  it("counts only the extra time on a day already credited", () => {
    const gain = correctionCreditGain({
      dateIso: "2026-12-08",
      timeZone: "Asia/Manila",
      daySessions: [session("s1", "COMPLETE", threePm)],
      sessionId: "s1",
      proposedTimeInUtc: null,
      proposedTimeOutUtc: fivePm,
      policyFor: () => policy,
    });
    // 09:00–15:00 credits 5h after the break; 09:00–17:00 credits 7h.
    expect(gain).toBe(2 * 60);
  });

  it("adds nothing when the times do not make a session", () => {
    const gain = correctionCreditGain({
      dateIso: "2026-12-08",
      timeZone: "Asia/Manila",
      daySessions: [],
      sessionId: null,
      proposedTimeInUtc: fivePm,
      proposedTimeOutUtc: nineAm,
      policyFor: () => policy,
    });
    expect(gain).toBe(0);
  });
});

describe("intern's status for today", () => {
  it("shows In office while a session is open", () => {
    expect(internTodayStatus("08:57", true)).toEqual({ kind: { type: "session", value: "OPEN" }, meta: "since 08:57" });
  });

  it("shows the day as complete once the intern has timed out", () => {
    expect(internTodayStatus(null, true)).toEqual({ kind: { type: "session", value: "COMPLETE" } });
  });

  it("shows No Time in yet before the first scan", () => {
    expect(internTodayStatus(null, false)).toEqual({ kind: { type: "today", value: "NOT_STARTED" } });
  });
});

describe("HR's line for a correction request", () => {
  it("shows both proposed times", () => {
    expect(hrProposalLabel({ timeIn: "09:00", timeOut: "17:00" })).toBe("Proposes 09:00–17:00");
  });

  it("names the one time proposed", () => {
    expect(hrProposalLabel({ timeOut: "17:00" })).toBe("Proposes Time out 17:00");
    expect(hrProposalLabel({ timeIn: "09:10" })).toBe("Proposes Time in 09:10");
  });

  it("falls back when no time is proposed", () => {
    expect(hrProposalLabel({})).toBe("Correction request");
  });
});

describe("page size from a query value", () => {
  it("defaults to 50 when missing or not a number", () => {
    expect(pageLimit(null)).toBe(50);
    expect(pageLimit(undefined)).toBe(50);
    expect(pageLimit("")).toBe(50);
    expect(pageLimit("abc")).toBe(50);
    expect(pageLimit(Number.NaN)).toBe(50);
  });

  it("keeps whole numbers between 1 and 200", () => {
    expect(pageLimit("20")).toBe(20);
    expect(pageLimit("0")).toBe(1);
    expect(pageLimit("-5")).toBe(1);
    expect(pageLimit("5000")).toBe(200);
    expect(pageLimit("12.7")).toBe(12);
    expect(pageLimit(75)).toBe(75);
  });
});
