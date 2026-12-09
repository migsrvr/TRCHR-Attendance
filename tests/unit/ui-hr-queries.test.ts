import { describe, expect, it } from "vitest";

import {
  getHrOverview,
  getHrShell,
  getInternList,
  getInternProfile,
  getAttendance,
  getAuditLog,
  getDepartments,
  getDtrReport,
  getOfficeSetup,
  getPolicies,
  getReviewDetail,
  getReviewQueue,
} from "@/lib/ui/queries/hr";
import { getInternHistory, getInternHome } from "@/lib/ui/queries/intern";

describe("HR sample data", () => {
  it("shows the same waiting count in the sidebar, the KPI and the Needs you list", async () => {
    const [shell, overview] = await Promise.all([getHrShell(), getHrOverview()]);
    expect(shell.reviewCount).toBe(overview.kpis.waitingOnHr);
    expect(overview.needsYou).toHaveLength(overview.kpis.waitingOnHr);
    expect(overview.kpis.oldestWaitingDays).toBe(overview.needsYou[0]!.ageDays);
  });

  it("keeps HR's name as a bracketed placeholder", async () => {
    expect((await getHrShell()).identity.name).toBe("[HR NAME]");
  });

  it("lists Needs you oldest first and keeps records on weekdays", async () => {
    const { needsYou } = await getHrOverview();
    const ages = needsYou.map((item) => item.ageDays);
    expect(ages).toEqual([...ages].sort((a, b) => b - a));
    for (const item of needsYou) {
      const weekday = new Date(`${item.dateIso}T00:00:00Z`).getUTCDay();
      expect(weekday === 0 || weekday === 6).toBe(false);
    }
  });

  it("sorts hours furthest behind first and finishing soonest first", async () => {
    const { behindPace, finishingSoon } = await getHrOverview();
    const paces = behindPace.map((row) => row.paceDeltaMinutes);
    expect(paces).toEqual([...paces].sort((a, b) => a! - b!));
    const ends = finishingSoon.map((row) => row.endDateIso);
    expect(ends).toEqual([...ends].sort());
  });

  it("agrees with Ana's own Home screen", async () => {
    const [{ behindPace }, home] = await Promise.all([getHrOverview(), getInternHome()]);
    const ana = behindPace.find((row) => row.name === "Ana Reyes")!;
    expect(ana.creditedMinutes).toBe(home.hours.creditedMinutes);
    expect(ana.requiredMinutes).toBe(home.hours.requiredMinutes);
    expect(ana.endDateIso).toBe(home.hours.endDateIso);
  });
});

describe("Interns sample data", () => {
  it("counts match the Overview and add up", async () => {
    const [list, overview] = await Promise.all([getInternList({}), getHrOverview()]);
    const { all, active, pending, finished, disabled } = list.counts;
    expect(active).toBe(overview.kpis.activeInterns);
    expect(all).toBe(active + pending + finished + disabled);
    expect(list.total).toBe(all);
  });

  it("filters by tab, search and department", async () => {
    const pending = await getInternList({ tab: "pending" });
    expect(pending.rows.every((row) => row.tab === "pending")).toBe(true);
    expect(pending.rows.map((row) => row.name)).toContain("Rina Mendoza");
    const search = await getInternList({ query: "BEA" });
    expect(search.rows.map((row) => row.name)).toEqual(["Bea Santos"]);
    const marketing = await getInternList({ department: "Marketing" });
    expect(marketing.rows.length).toBeGreaterThan(0);
    expect(marketing.rows.every((row) => row.department === "Marketing")).toBe(true);
    expect((await getInternList({ tab: "nonsense" as never })).tab).toBe("all");
  });

  it("has a profile for every row that links to one, and Ana's matches her Home", async () => {
    const list = await getInternList({});
    for (const row of list.rows.filter((r) => r.tab !== "pending")) {
      expect(await getInternProfile(row.id)).not.toBeNull();
    }
    expect(await getInternProfile("nobody")).toBeNull();
    const [ana, home] = await Promise.all([getInternProfile("ana-reyes"), getInternHome()]);
    expect(ana!.hours.creditedMinutes).toBe(home.hours.creditedMinutes);
    expect(ana!.recentDays.map((day) => day.dateIso)).toEqual([
      "2026-10-19",
      "2026-10-16",
      "2026-10-15",
      "2026-10-14",
      "2026-10-13",
    ]);
  });
});

describe("Reviews sample data", () => {
  it("waiting on you is the Overview's Needs you list", async () => {
    const [queue, overview] = await Promise.all([getReviewQueue({ tab: "you" }), getHrOverview()]);
    expect(queue.counts.you).toBe(overview.kpis.waitingOnHr);
    expect(queue.rows.map((row) => row.id)).toEqual(overview.needsYou.map((item) => item.id));
    const { you, intern, decided, all } = queue.counts;
    expect(all).toBe(you + intern + decided);
  });

  it("filters by tab, intern search, department and Jev reading", async () => {
    expect((await getReviewQueue({ tab: "intern" })).rows.every((row) => row.tab === "intern")).toBe(true);
    expect((await getReviewQueue({ query: "paolo" })).rows.map((row) => row.internName)).toEqual(["Paolo Cruz"]);
    expect((await getReviewQueue({ department: "Finance" })).rows.every((row) => row.department === "Finance")).toBe(true);
    const manual = await getReviewQueue({ jev: "manual" });
    expect(manual.rows.map((row) => row.internName)).toContain("Bea Santos");
    expect(manual.rows.every((row) => row.jevCategory === null)).toBe(true);
  });

  it("has a detail page for every correction anyone links to", async () => {
    const [queue, ana] = await Promise.all([getReviewQueue({ tab: "all" }), getInternProfile("ana-reyes")]);
    const ids = new Set([
      ...queue.rows.filter((row) => row.href.startsWith("/hr/reviews/")).map((row) => row.id),
      ...ana!.corrections.map((correction) => correction.id),
    ]);
    for (const id of ids) expect(await getReviewDetail(id), id).not.toBeNull();
    expect(await getReviewDetail("nope")).toBeNull();
  });

  it("matches Ana's own view of her Oct 15 request", async () => {
    const detail = (await getReviewDetail("corr-oct15"))!;
    expect(detail.version).toBe(3);
    expect(detail.proposed.creditedMinutes - detail.recorded.creditedMinutes).toBe(481);
    expect(detail.comments.map((comment) => comment.author)).toEqual(["intern", "hr", "intern"]);
    expect(detail.jev).toMatchObject({ status: "read", version: 3 });
    expect(detail.hours.creditedMinutes).toBe(18750);
  });
});

describe("Attendance sample data", () => {
  it("groups weekdays newest first, with today flagged", async () => {
    const { days } = await getAttendance({});
    const dates = days.map((day) => day.dateIso);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(days[0]).toMatchObject({ dateIso: "2026-10-19", isToday: true });
    for (const date of dates) expect([0, 6]).not.toContain(new Date(`${date}T00:00:00Z`).getUTCDay());
  });

  it("agrees with Ana's history and the Overview's office list", async () => {
    const [{ days }, history, overview] = await Promise.all([getAttendance({}), getInternHistory("2026-10"), getHrOverview()]);
    for (const day of days) {
      const ana = day.rows.find((row) => row.internId === "ana-reyes");
      const own = history.days.find((candidate) => candidate.dateIso === day.dateIso);
      if (ana && own) expect(ana.creditedMinutes ?? null, day.dateIso).toBe(own.kind === "incomplete" ? null : own.creditedMinutes);
    }
    const today = days[0]!.rows;
    for (const item of overview.officeToday) {
      expect(today.find((row) => row.internId === item.internId)?.status, item.name).toEqual(item.status);
    }
  });

  it("holds Luis's after-midnight session with no credit", async () => {
    const { days } = await getAttendance({ status: "review" });
    const luis = days.flatMap((day) => day.rows).find((row) => row.id === "sess-luis-oct16")!;
    expect(luis).toMatchObject({ held: true, creditedMinutes: null, status: { type: "session", value: "REVIEW" } });
    expect(days.flatMap((day) => day.rows).every((row) => row.filter === "review")).toBe(true);
  });

  it("filters by intern and department, dropping empty days", async () => {
    const luis = await getAttendance({ query: "luis" });
    expect(luis.days.flatMap((day) => day.rows.map((row) => row.internName))).toEqual(["Luis Ramos"]);
    expect(luis.days).toHaveLength(1);
    const it = await getAttendance({ department: "IT" });
    expect(it.days.flatMap((day) => day.rows).every((row) => row.department === "IT")).toBe(true);
  });

  it("opens a detail for every row, and explains Luis's held session", async () => {
    const all = await getAttendance({});
    for (const row of all.days.flatMap((day) => day.rows)) {
      expect((await getAttendance({ session: row.id })).selected?.id, row.id).toBe(row.id);
    }
    expect((await getAttendance({ session: "nope" })).selected).toBeNull();
    const luis = (await getAttendance({ session: "sess-luis-oct16" })).selected!;
    expect(luis.heldReason).toMatch(/next calendar day/);
    expect(luis.scans.map((scan) => scan.time)).toEqual(["16:10:07", "00:40:51"]);
    expect(luis.scans[1]!.dateIso).toBe("2026-10-17");
    expect(luis.canAskForCorrection).toBe(true);
    expect(luis.elapsedMinutes).toBe(510);
  });
});

describe("DTR sample data", () => {
  it("opens on this month so far, including today's open session", async () => {
    const page = await getDtrReport({});
    expect(page.title).toBe("Ana Reyes · Oct 1–19, 2026");
    expect(page.scope.period).toBe("month_to_date");
    expect(page.todayIso).toBe("2026-10-19");
    if (page.report.kind !== "intern") throw new Error("expected an intern report");
    expect(page.report.creditedMinutes).toBe(4121 + 479);
    expect(page.report.workdays).toBe(13);
    expect(page.report.days.at(-1)).toMatchObject({ dateIso: "2026-10-19", state: "open" });
  });

  it("counts the whole month's workdays only up to today", async () => {
    const page = await getDtrReport({ period: "month" });
    expect(page.title).toBe("Ana Reyes · Oct 1–31, 2026");
    if (page.report.kind !== "intern") throw new Error("expected an intern report");
    expect(page.report.workdays).toBe(13);
    expect(page.report.days.at(-1)?.dateIso).toBe("2026-10-19");
  });

  it("matches the canvas for Ana, Oct 1–15", async () => {
    const page = await getDtrReport({ period: "custom", from: "2026-10-01", to: "2026-10-15" });
    expect(page.title).toBe("Ana Reyes · Oct 1–15, 2026");
    const report = page.report;
    if (report.kind !== "intern") throw new Error("expected an intern report");
    expect(report.creditedMinutes).toBe(4121);
    expect(report.daysCredited).toBe(9);
    expect(report.workdays).toBe(11);
    expect(report.pending).toEqual([{ dateIso: "2026-10-15", reason: "missed clock-out", href: "/hr/reviews/corr-oct15" }]);
    expect(report.remainingMinutes).toBe(10410);
    expect(report.days).toHaveLength(11);
  });

  it("can leave pending days out of the preview without changing the total", async () => {
    const page = await getDtrReport({ options: "1", each: "1", period: "custom", from: "2026-10-01", to: "2026-10-15" });
    if (page.report.kind !== "intern") throw new Error("expected an intern report");
    expect(page.report.days.map((day) => day.dateIso)).not.toContain("2026-10-15");
    expect(page.report.creditedMinutes).toBe(4121);
  });

  it("stops at today and shows today's open session", async () => {
    const page = await getDtrReport({ period: "second", from: "2026-10-01" });
    if (page.report.kind !== "intern") throw new Error("expected an intern report");
    expect(page.report.days.map((day) => [day.dateIso, day.state])).toEqual([
      ["2026-10-16", "credited"],
      ["2026-10-19", "open"],
    ]);
  });

  it("totals a department from the same per-intern numbers", async () => {
    const page = await getDtrReport({ subject: "department:Marketing", period: "custom", from: "2026-10-01", to: "2026-10-15" });
    if (page.report.kind !== "department") throw new Error("expected a department report");
    expect(page.report.interns.find((intern) => intern.id === "ana-reyes")?.creditedMinutes).toBe(4121);
    expect(page.report.creditedMinutes).toBe(page.report.interns.reduce((sum, intern) => sum + intern.creditedMinutes, 0));
  });

  it("falls back to the default period when a custom range is invalid", async () => {
    const page = await getDtrReport({ period: "custom", from: "2026-10-20", to: "2026-10-01" });
    expect(page.rangeError).toMatch(/before the start/);
    expect(page.title).toContain("Oct 1–19, 2026");
    expect(page.exportHref).toContain("period=month_to_date");
  });
});

describe("Setup sample data", () => {
  it("department counts add up to the Overview and directory", async () => {
    const [rows, overview, list] = await Promise.all([getDepartments(), getHrOverview(), getInternList({})]);
    expect(rows.reduce((sum, row) => sum + row.activeInterns, 0)).toBe(overview.kpis.activeInterns);
    expect(rows.reduce((sum, row) => sum + row.finished, 0)).toBe(list.counts.finished);
    expect(rows.filter((row) => row.status.type === "department" && row.status.value === "ACTIVE").map((row) => row.name).sort()).toEqual(
      [...list.departments].sort(),
    );
  });

  it("has one active policy and opens the draft by default", async () => {
    const [office, policies] = await Promise.all([getOfficeSetup(), getPolicies()]);
    expect(office.activePolicy.version).toBe(2);
    expect(policies.selected).toMatchObject({ version: 3, state: "DRAFT", copiedFrom: 2 });
    expect(policies.base?.version).toBe(2);
    expect((await getPolicies(1)).selected.state).toBe("SUPERSEDED");
    expect((await getPolicies(99)).selected.version).toBe(3);
  });

  it("lists the audit log newest first and filters it", async () => {
    const log = await getAuditLog({});
    const times = log.entries.map((entry) => entry.at);
    expect(times).toEqual([...times].sort().reverse());
    expect(log.total).toBe(186);
    expect((await getAuditLog({ who: "system" })).entries.map((entry) => entry.action)).toEqual(["Held session for review"]);
    expect((await getAuditLog({ category: "qr" })).entries).toHaveLength(1);
    const ana = await getAuditLog({ query: "ana reyes" });
    expect(ana.entries.every((entry) => entry.record.label.includes("Ana Reyes"))).toBe(true);
    expect(ana.exportHref).toBe("/hr/audit/export?q=ana+reyes");
  });

  it("audit links point at records that exist", async () => {
    const log = await getAuditLog({});
    const luis = log.entries.find((entry) => entry.record.label.startsWith("Luis"))!;
    expect((await getAttendance({ session: new URL(`http://x${luis.record.href}`).searchParams.get("session")! })).selected).not.toBeNull();
    for (const entry of log.entries.filter((candidate) => candidate.record.href?.startsWith("/hr/reviews/"))) {
      expect(await getReviewDetail(entry.record.href!.split("/").pop()!), entry.id).not.toBeNull();
    }
  });
});
