import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { OverviewView } from "@/components/views/hr/overview-view";
import { getHrOverview } from "@/lib/ui/queries/hr";

describe("OverviewView", () => {
  it("shows four KPIs with Waiting on HR in the attention color", async () => {
    const html = renderToStaticMarkup(<OverviewView data={await getHrOverview()} />);
    for (const label of ["In office now", "Done for today", "Missing Time out", "Waiting on HR"]) {
      expect(html).toContain(label);
    }
    expect(html).toMatch(/Waiting on HR<\/p><p[^>]*text-attn[^>]*>4<\/p>/);
    expect(html).toContain("of 24 active interns");
    expect(html).toContain("oldest has waited 4 days");
    expect(html).toContain("Monday, October 19, 2026");
  });

  it("links each Needs you row to its review and flags the overdue one", async () => {
    const data = await getHrOverview();
    const html = renderToStaticMarkup(<OverviewView data={data} />);
    for (const item of data.needsYou) expect(html).toContain(`href="${item.href}"`);
    expect(html).toContain('href="/hr/reviews/corr-oct15"');
    expect(html).toContain("Ana Reyes · correction for Oct 15");
    expect(html).toMatch(/text-attn[^>]*>4d</);
    expect(html).toMatch(/text-muted-foreground[^>]*>3d</);
    expect(html.match(/>JEV</g)?.length).toBe(data.needsYou.filter((item) => item.jevRead).length);
    expect(html.match(/Overdue \(3\+ days\)/g)).toHaveLength(1);
    expect(html.match(/Held for review/g)).toHaveLength(1);
  });

  it("lists a flagged scan with its reasons and a link to the session", async () => {
    const data = await getHrOverview();
    const html = renderToStaticMarkup(
      <OverviewView
        data={{
          ...data,
          needsYou: [
            {
              id: "scan-1",
              href: "/hr/attendance?session=sess-1#session-detail",
              internName: "Ana Cruz",
              subject: "scan",
              dateIso: "2026-12-07",
              detail: "Not on office Wi-Fi · 2 refused tries first",
              jevRead: false,
              status: { type: "scan", value: "ACCEPTED" },
              ageDays: 0,
            },
          ],
        }}
      />,
    );
    expect(html).toContain("Ana Cruz · flagged scan on");
    expect(html).toContain("Not on office Wi-Fi · 2 refused tries first");
    expect(html).toContain('href="/hr/attendance?session=sess-1#session-detail"');
  });

  it("lists who is at the office with live and settled marks", async () => {
    const html = renderToStaticMarkup(<OverviewView data={await getHrOverview()} />);
    expect(html).toContain("At the office today");
    expect(html).toContain("since 08:57");
    expect(html).toContain("Refused scan");
    expect(html).toContain("View all 21 scans today");
  });

  it("orders the hours table furthest behind first, with pace marks", async () => {
    const html = renderToStaticMarkup(<OverviewView data={await getHrOverview()} />);
    const bea = html.indexOf("Bea Santos</a>");
    const carlo = html.indexOf("Carlo Bautista</a>");
    const ana = html.indexOf("Ana Reyes</a>");
    expect(bea).toBeGreaterThan(-1);
    expect(bea).toBeLessThan(carlo);
    expect(carlo).toBeLessThan(ana);
    expect(html).toContain("312h 30m / 486h");
    expect(html).toMatch(/text-attn[^>]*>−41h</);
    expect(html).toMatch(/aria-selected="true"[^>]*>Behind pace</);
    expect(html).toContain("Finishing soon");
  });

  it("shows no end date or pace for an intern without an end date", async () => {
    const data = await getHrOverview();
    const openEnded = { ...data.behindPace[0]!, name: "Open Ended", endDateIso: null, paceDeltaMinutes: null };
    const html = renderToStaticMarkup(<OverviewView data={{ ...data, behindPace: [openEnded] }} />);
    expect(html).toContain("Open Ended</a>");
    expect(html).not.toContain("On track");
    expect(html.match(/>—<\/td>/g)).toHaveLength(2);
  });

  it("says when nothing is waiting", async () => {
    const data = await getHrOverview();
    const html = renderToStaticMarkup(
      <OverviewView data={{ ...data, needsYou: [], kpis: { ...data.kpis, waitingOnHr: 0, oldestWaitingDays: null } }} />,
    );
    expect(html).toContain("Nothing waiting on you.");
    expect(html).toContain("nothing waiting");
  });

  it("shows a quiet holiday banner when today is a configured holiday", async () => {
    const data = await getHrOverview();
    const normalHtml = renderToStaticMarkup(<OverviewView data={data} />);
    expect(normalHtml).not.toContain("Today is a holiday");

    const holidayHtml = renderToStaticMarkup(
      <OverviewView
        data={{
          ...data,
          todayHoliday: { date: data.todayIso, name: "Bonifacio Day", type: "REGULAR" },
        }}
      />,
    );
    expect(holidayHtml).toContain("Today is a holiday · Bonifacio Day");
    expect(holidayHtml).toContain("Regular holiday");
    expect(holidayHtml).toContain("interns are not expected in the office today");
  });
});
