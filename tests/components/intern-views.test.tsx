import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CorrectionsView } from "@/components/views/intern/corrections-view";
import { HistoryView } from "@/components/views/intern/history-view";
import { HomeView } from "@/components/views/intern/home-view";
import { getInternCorrections, getInternHistory, getInternHome } from "@/lib/ui/queries/intern";

describe("HomeView", () => {
  it("greets Ana and shows today's open session with a Scan OUT action", async () => {
    const html = renderToStaticMarkup(<HomeView data={await getInternHome()} />);
    expect(html).toContain("Good afternoon, Ana");
    expect(html).toContain("Monday, October 19");
    expect(html).toContain("In office");
    expect(html).toContain("since 08:57");
    expect(html).toContain('href="/scan"');
    expect(html).toContain("Scan OUT");
    expect(html).toContain("312h 30m");
    expect(html).toContain('href="/corrections/corr-oct15"');
    expect(html).toContain("Waiting on HR");
  });

  it("asks for the IN scan when nothing is recorded yet", async () => {
    const home = await getInternHome();
    const html = renderToStaticMarkup(
      <HomeView data={{ ...home, nowClock: "08:10", today: { openSince: null, sessions: [] }, openCorrection: null }} />,
    );
    expect(html).toContain("Good morning, Ana");
    expect(html).toContain("No Time in yet");
    expect(html).toContain("Scan IN");
    expect(html).not.toContain("/corrections/corr-");
  });

  it("shows a quiet holiday banner when today is a configured holiday", async () => {
    const home = await getInternHome();
    const normalHtml = renderToStaticMarkup(<HomeView data={home} />);
    expect(normalHtml).not.toContain("Today is a holiday");

    const holidayHtml = renderToStaticMarkup(
      <HomeView
        data={{
          ...home,
          todayHoliday: { date: home.todayIso, name: "Independence Day", type: "REGULAR" },
        }}
      />,
    );
    expect(holidayHtml).toContain("Today is a holiday · Independence Day");
    expect(holidayHtml).toContain("Regular holiday");
    expect(holidayHtml).toContain("your hours will still count");
  });
});

describe("HistoryView", () => {
  it("shows the month totals and one row per day", async () => {
    const html = renderToStaticMarkup(<HistoryView data={await getInternHistory("2026-10")} />);
    expect(html).toContain("October 2026");
    expect(html).toContain("76h 40m");
    expect(html).toContain("of 13 workdays");
    expect(html.match(/data-day=/g)).toHaveLength(13);
  });

  it("links days to their correction or to a new request", async () => {
    const html = renderToStaticMarkup(<HistoryView data={await getInternHistory("2026-10")} />);
    expect(html).toContain('href="/corrections/corr-oct15"');
    expect(html).toContain("Correction waiting on HR");
    expect(html).toContain('href="/corrections/new?date=2026-10-09"');
    expect(html).toContain("Corrected by HR");
  });

  it("steps back a month, and can't go past the current one", async () => {
    const html = renderToStaticMarkup(<HistoryView data={await getInternHistory("2026-10")} />);
    expect(html).toContain('href="/history?month=2026-09"');
    expect(html).not.toContain('href="/history?month=2026-11"');
  });

  it("explains an empty month", async () => {
    const html = renderToStaticMarkup(<HistoryView data={await getInternHistory("2026-09")} />);
    expect(html).toContain("No attendance recorded in September 2026");
    expect(html).toContain('href="/history?month=2026-10"');
  });

  it("renders unworked holiday rows without a correction link and tags worked holidays", async () => {
    const history = await getInternHistory("2026-10");
    const html = renderToStaticMarkup(
      <HistoryView
        data={{
          ...history,
          days: [
            {
              dateIso: "2026-10-12",
              sessions: [],
              creditedMinutes: null,
              kind: "holiday",
              holidayName: "Company foundation day",
              holidayType: "OFFICE_CLOSURE",
            },
            {
              dateIso: "2026-10-13",
              sessions: [{ start: "09:00", end: "18:00" }],
              creditedMinutes: 480,
              kind: "complete",
              holidayName: "Special office day",
              holidayType: "SPECIAL_NON_WORKING",
            },
          ],
        }}
      />,
    );
    expect(html).toContain("Holiday · Company foundation day");
    expect(html).toContain("Office closure");
    expect(html).not.toContain("Request a correction");
    expect(html).not.toContain('href="/corrections/new?date=2026-10-12"');
    expect(html).toContain("Holiday · Special office day");
    expect(html).toContain("8h 00m");
  });
});

describe("CorrectionsView", () => {
  it("lists open and decided requests with the right status and outcome", async () => {
    const html = renderToStaticMarkup(<CorrectionsView data={await getInternCorrections()} />);
    expect(html).toContain('href="/corrections/new"');
    expect(html).toContain("Thu, Oct 15 · Missed Time out");
    expect(html).toContain("You proposed Time out");
    expect(html).toContain("Waiting on HR");
    expect(html).toContain("+7h 35m");
    expect(html).toContain("Rejected");
    expect(html).toContain("approved leave");
  });

  it("invites a request when there are none", async () => {
    const data = await getInternCorrections();
    const html = renderToStaticMarkup(<CorrectionsView data={{ ...data, open: [], decided: [] }} />);
    expect(html).toContain("No requests yet");
  });
});
