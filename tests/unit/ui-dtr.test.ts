import { describe, expect, it } from "vitest";

import { toCsv } from "@/lib/ui/csv";
import {
  defaultPeriod,
  dtrSearch,
  formatRange,
  lastDayOfMonth,
  parseDtrScope,
  periodRange,
  validateRange,
  workdaysBetween,
  workdaysSoFar,
} from "@/lib/ui/dtr";

describe("DTR periods", () => {
  it("covers this month so far, the whole month and last month", () => {
    expect(periodRange("month_to_date", "2026-12-04")).toEqual({ from: "2026-12-01", to: "2026-12-04" });
    expect(periodRange("month", "2026-12-04")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodRange("last_month", "2026-12-04")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("handles month ends, leap years and January", () => {
    expect(periodRange("month", "2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(periodRange("last_month", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(periodRange("last_month", "2027-01-05")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodRange("month_to_date", "2026-10-01")).toEqual({ from: "2026-10-01", to: "2026-10-01" });
    expect(lastDayOfMonth(2026, 4)).toBe(30);
  });

  it("defaults to this month so far, so today is included", () => {
    expect(defaultPeriod("2026-10-19")).toEqual({ period: "month_to_date", from: "2026-10-01", to: "2026-10-19" });
    expect(defaultPeriod("2027-01-01")).toEqual({ period: "month_to_date", from: "2027-01-01", to: "2027-01-01" });
  });

  it("counts Monday to Friday", () => {
    expect(workdaysBetween("2026-10-01", "2026-10-15")).toBe(11);
    expect(workdaysBetween("2026-10-17", "2026-10-18")).toBe(0);
  });

  it("counts workdays only up to today", () => {
    expect(workdaysSoFar("2026-10-01", "2026-10-31", "2026-10-15")).toBe(11);
    expect(workdaysSoFar("2026-09-01", "2026-09-30", "2026-10-15")).toBe(22);
    expect(workdaysSoFar("2026-11-01", "2026-11-30", "2026-10-15")).toBe(0);
    expect(workdaysSoFar("2026-10-01", "2026-10-31", "2026-10-15", [1, 2, 3, 4, 5, 6])).toBe(13);
  });

  it("rejects reversed or overly long ranges", () => {
    expect(validateRange("2026-10-15", "2026-10-01")).toMatch(/after/);
    expect(validateRange("2026-08-01", "2026-10-15")).toMatch(/62 days/);
    expect(validateRange("2026-10-01", "2026-10-15")).toBeNull();
  });

  it("formats ranges compactly", () => {
    expect(formatRange("2026-10-01", "2026-10-15")).toBe("Oct 1–15, 2026");
    expect(formatRange("2026-10-16", "2026-11-03")).toBe("Oct 16 – Nov 3, 2026");
    expect(formatRange("2026-12-16", "2027-01-05")).toBe("Dec 16, 2026 – Jan 5, 2027");
  });
});

describe("parseDtrScope", () => {
  const defaults = { todayIso: "2026-10-19", defaultInternId: "ana-reyes" };

  it("fills sensible defaults", () => {
    expect(parseDtrScope({}, defaults)).toEqual({
      scope: {
        subject: { kind: "intern", id: "ana-reyes" },
        period: "month_to_date",
        from: "2026-10-01",
        to: "2026-10-19",
        eachSession: true,
        includePending: true,
        includeRaw: false,
      },
      error: null,
    });
  });

  it("reads a department, a preset and unchecked options", () => {
    const { scope } = parseDtrScope({ subject: "department:Marketing", period: "last_month", options: "1", raw: "1" }, defaults);
    expect(scope).toMatchObject({
      subject: { kind: "department", name: "Marketing" },
      period: "last_month",
      from: "2026-09-01",
      to: "2026-09-30",
      eachSession: false,
      includePending: false,
      includeRaw: true,
    });
  });

  it("works out presets from today, not from the dates in the address", () => {
    const { scope } = parseDtrScope({ period: "month", from: "2026-03-01", to: "2026-03-31" }, defaults);
    expect(scope).toMatchObject({ period: "month", from: "2026-10-01", to: "2026-10-31" });
  });

  it("opens old half-month links as a custom range with the same dates", () => {
    expect(parseDtrScope({ period: "first", from: "2026-09-20" }, defaults).scope).toMatchObject({
      period: "custom",
      from: "2026-09-01",
      to: "2026-09-15",
    });
    expect(parseDtrScope({ period: "second", from: "2028-02-03" }, defaults).scope).toMatchObject({
      period: "custom",
      from: "2028-02-16",
      to: "2028-02-29",
    });
  });

  it("keeps a bad custom range and reports it", () => {
    const { scope, error } = parseDtrScope({ period: "custom", from: "2026-10-20", to: "2026-10-01" }, defaults);
    expect(scope.period).toBe("custom");
    expect(error).toMatch(/after/);
  });

  it("links presets without dates and custom ranges with both", () => {
    const preset = dtrSearch(parseDtrScope({ period: "last_month" }, defaults).scope);
    expect(preset).toContain("period=last_month");
    expect(preset).not.toContain("from=");
    const custom = dtrSearch(parseDtrScope({ period: "custom", from: "2026-10-02", to: "2026-10-09" }, defaults).scope);
    expect(custom).toContain("from=2026-10-02");
    expect(custom).toContain("to=2026-10-09");
  });
});

describe("toCsv", () => {
  it("quotes commas, quotes and line breaks, and uses CRLF with a BOM", () => {
    const csv = toCsv([
      ["Date", "Notes"],
      ["2026-10-06", 'Gap, "short"\nnext'],
    ]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toBe('﻿Date,Notes\r\n2026-10-06,"Gap, ""short""\nnext"\r\n');
  });

  it("defuses cells a spreadsheet would run as formulas", () => {
    expect(toCsv([["=HYPERLINK(1)", "+1", "-2", "@x", "8h 01m"]])).toBe("﻿'=HYPERLINK(1),'+1,'-2,'@x,8h 01m\r\n");
  });
});
