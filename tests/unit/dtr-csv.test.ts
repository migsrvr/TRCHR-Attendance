import { describe, expect, it } from "vitest";

import { dtrCsv, dtrCsvRows, dtrFilename } from "@/lib/ui/dtr-csv";
import { getDtrReport } from "@/lib/ui/queries/hr";

describe("DTR CSV", () => {
  it("has one line per session, marks pending, and ends with the total", async () => {
    const rows = dtrCsvRows(await getDtrReport({ period: "custom", from: "2026-10-01", to: "2026-10-15" }));
    expect(rows[0]).toEqual(["Date", "Day", "Time in", "Time out", "Credited", "Credited minutes", "Status", "Notes"]);
    const oct6 = rows.filter((row) => row[0] === "2026-10-06");
    expect(oct6.map((row) => [row[2], row[3], row[4]])).toEqual([
      ["08:58", "12:01", "7h 30m"],
      ["13:00", "17:30", ""],
    ]);
    expect(rows.find((row) => row[0] === "2026-10-15")?.[6]).toBe("Pending, not in total");
    expect(rows.at(-1)?.slice(0, 6)).toEqual(["Total credited", "", "", "", "68h 41m", "4121"]);
  });

  it("puts a day on one line when asked, and adds raw elapsed when asked", async () => {
    const rows = dtrCsvRows(await getDtrReport({ options: "1", pending: "1", raw: "1" }));
    const oct6 = rows.filter((row) => row[0] === "2026-10-06");
    expect(oct6).toHaveLength(1);
    expect(oct6[0]!.slice(2, 4)).toEqual(["08:58", "17:30"]);
    expect(rows[0]!.at(-1)).toBe("Raw elapsed (not credited)");
    expect(oct6[0]!.at(-1)).toBe("7h 33m");
  });

  it("exports a department summary and names the file", async () => {
    const page = await getDtrReport({ subject: "department:Marketing", period: "custom", from: "2026-10-01", to: "2026-10-15" });
    expect(dtrCsvRows(page)[0]![0]).toBe("Intern");
    expect(dtrFilename(page)).toBe("dtr-marketing-2026-10-01-to-2026-10-15.csv");
    expect(dtrCsv(page).endsWith("\r\n")).toBe(true);
  });

  it("marks unworked holiday rows as Holiday and keeps worked holiday notes alongside credited hours", async () => {
    const base = await getDtrReport({ period: "custom", from: "2026-10-01", to: "2026-10-05" });
    if (base.report.kind !== "intern") throw new Error("expected intern report");
    const withHolidays = {
      ...base,
      report: {
        ...base.report,
        days: [
          {
            dateIso: "2026-10-01",
            sessions: [],
            state: "holiday" as const,
            creditedMinutes: 0,
            rawMinutes: null,
            holidayName: "Company foundation day",
            holidayType: "OFFICE_CLOSURE" as const,
            note: "Company foundation day (Office closure)",
          },
          {
            dateIso: "2026-10-02",
            sessions: [{ start: "09:00", end: "18:00" }],
            state: "credited" as const,
            creditedMinutes: 480,
            rawMinutes: 540,
            holidayName: "Special holiday",
            holidayType: "SPECIAL_NON_WORKING" as const,
            note: "Holiday: Special holiday",
          },
        ],
        creditedMinutes: 480,
      },
    };
    const rows = dtrCsvRows(withHolidays);
    expect(rows[1]).toEqual([
      "2026-10-01",
      "Thu",
      "",
      "",
      "",
      "",
      "Holiday",
      "Company foundation day (Office closure)",
    ]);
    expect(rows[2]).toEqual([
      "2026-10-02",
      "Fri",
      "09:00",
      "18:00",
      "8h 00m",
      "480",
      "Credited",
      "Holiday: Special holiday",
    ]);
  });
});
