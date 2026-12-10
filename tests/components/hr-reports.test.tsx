import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReportsView } from "@/components/views/hr/reports-view";
import { getDtrReport } from "@/lib/ui/queries/hr";

describe("ReportsView", () => {
  it("has a labelled scope form that submits with GET", async () => {
    const html = renderToStaticMarkup(<ReportsView data={await getDtrReport({})} />);
    expect(html).toContain("Daily time records");
    expect(html).toMatch(/<form[^>]*action="\/hr\/reports"/);
    expect(html).toContain('for="dtr-subject"');
    expect(html).toContain("All interns in Marketing");
    expect(html).toMatch(/<legend[^>]*>Period<\/legend>/);
    const monthToDate = html.match(/<input type="radio"[^>]*value="month_to_date"[^>]*>/)?.[0] ?? "";
    expect(monthToDate).toContain('name="period"');
    expect(monthToDate).toContain('checked=""');
    expect(html.match(/<input type="radio"[^>]*name="period"/g)).toHaveLength(4);
    expect(html).not.toContain("1st–15th");
    expect(html).toMatch(/<legend[^>]*>Include<\/legend>/);
    expect(html).toContain("Report options");
    expect(html).toContain("Show each Time in/out pair separately");
    expect(html).toContain("Include total time before deductions");
    expect(html).toContain("Update preview");
  });

  it("previews totals, the pending notice and one line per session", async () => {
    const html = renderToStaticMarkup(<ReportsView data={await getDtrReport({})} />);
    expect(html).toContain("Ana Reyes · Oct 1–19, 2026");
    expect(html).toContain("76h 40m");
    expect(html).toContain("of 13 workdays");
    expect(html).not.toContain("workdays so far");
    expect(html).toContain("Oct 15 is not in the total yet.");
    expect(html).toContain('href="/hr/reviews/corr-oct15"');
    expect(html).toMatch(/08:58–12:01<br\/>13:00–17:30/);
    expect(html).toContain("Trimmed to schedule");
    expect(html).toContain("Overdue (3+ days)");
    expect(html).toContain("Total credited");
  });

  it("exports CSV for the same scope, and marks PDF as waiting on HR", async () => {
    const html = renderToStaticMarkup(<ReportsView data={await getDtrReport({})} />);
    expect(html).toMatch(/href="\/hr\/reports\/export\?subject=ana-reyes&amp;period=month_to_date&amp;options=1[^"]*"[^>]*download=""/);
    expect(html).toContain("Export CSV");
    const pdf = html.slice(html.indexOf('aria-disabled="true"'));
    expect(pdf.slice(0, pdf.indexOf("</span>"))).toContain("PDF layout");
    expect(html).toContain("needs HR template");
  });

  it("shows a department summary", async () => {
    const html = renderToStaticMarkup(<ReportsView data={await getDtrReport({ subject: "department:Marketing" })} />);
    expect(html).toContain("Marketing · Oct 1–19, 2026");
    expect(html).toContain("Ana Reyes");
    expect(html).toContain("Marco Dela Cruz");
  });

  it("explains a bad custom range next to the dates", async () => {
    const html = renderToStaticMarkup(<ReportsView data={await getDtrReport({ period: "custom", from: "2026-10-20", to: "2026-10-01" })} />);
    expect(html).toMatch(/role="alert"[^>]*>The end date is before the start date/);
    expect(html).toContain("Showing Oct 1–19, 2026 until the range is fixed.");
  });

  it("shows each choice with its dates, worked out from the office's today", async () => {
    const html = renderToStaticMarkup(<ReportsView data={await getDtrReport({})} />);
    expect(html).toContain("This month so far");
    expect(html).toContain("Oct 1–19");
    expect(html).toContain("Whole month");
    expect(html).toContain("Oct 1–31");
    expect(html).toContain("Last month");
    expect(html).toContain("Sep 1–30");
    expect(html).toContain("Custom");
  });

  it("counts only the workdays so far when the range runs past today", async () => {
    const html = renderToStaticMarkup(<ReportsView data={await getDtrReport({ period: "month" })} />);
    expect(html).toContain("Ana Reyes · Oct 1–31, 2026");
    expect(html).toContain("of 13 workdays so far");
  });

  it("renders unworked holiday rows muted with a Holiday badge and keeps worked holiday notes", async () => {
    const base = await getDtrReport({ period: "custom", from: "2026-08-21", to: "2026-08-31" });
    const html = renderToStaticMarkup(<ReportsView data={base} />);
    expect(html).toContain("Ninoy Aquino Day · Special non-working day");
    expect(html).toContain("National Heroes Day · Regular holiday");
    expect(html).toContain(">Holiday<");

    if (base.report.kind !== "intern") throw new Error("expected intern report");
    const workedHtml = renderToStaticMarkup(
      <ReportsView
        data={{
          ...base,
          report: {
            ...base.report,
            days: [
              {
                dateIso: "2026-08-31",
                sessions: [{ start: "09:00", end: "18:00" }],
                state: "credited",
                creditedMinutes: 480,
                rawMinutes: 540,
                holidayName: "National Heroes Day",
                holidayType: "REGULAR",
                note: "Holiday: National Heroes Day",
              },
            ],
            creditedMinutes: 480,
            daysCredited: 1,
          },
        }}
      />,
    );
    expect(workedHtml).toContain("Holiday: National Heroes Day");
    expect(workedHtml).toContain("8h 00m");
  });
});
