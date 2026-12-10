import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { HrShell } from "@/components/shell/hr-shell";
import { AttendanceView } from "@/components/views/hr/attendance-view";
import { AuditLogView } from "@/components/views/hr/audit-log-view";
import { InternsView } from "@/components/views/hr/interns-view";
import { OverviewView } from "@/components/views/hr/overview-view";
import { ReviewsView } from "@/components/views/hr/reviews-view";
import { getAttendance, getAuditLog, getHrOverview, getHrShell, getInternList, getReviewQueue } from "@/lib/ui/queries/hr";

// next/link does not put `prefetch` in its markup; this stand-in shows it.
vi.mock("next/link", () => ({
  default: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean | null; children?: ReactNode }) =>
    createElement("a", { href, "data-prefetch": prefetch === undefined ? "default" : String(prefetch), ...rest }, children),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }));

/** `data-prefetch` of every link whose href starts with `prefix`. */
function prefetchOf(html: string, prefix: string): string[] {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...html.matchAll(new RegExp(`<a href="${escaped}[^"]*" data-prefetch="([^"]*)"`, "g"))].map((match) => match[1]!);
}

/**
 * Each prefetch of an HR page is a server render with database reads, so row
 * links in HR tables never prefetch; only the sidebar does.
 */
describe("HR link prefetching", () => {
  it("keeps the sidebar prefetching", async () => {
    const html = renderToStaticMarkup(
      <HrShell shell={await getHrShell()} active="overview" title="Overview">
        <p>content</p>
      </HrShell>,
    );
    const sidebar = prefetchOf(html, "/hr/interns");
    expect(sidebar.length).toBeGreaterThan(0);
    expect(sidebar).not.toContain("false");
    const holidays = prefetchOf(html, "/hr/setup/holidays");
    expect(holidays.length).toBeGreaterThan(0);
    expect(holidays).not.toContain("false");
  });

  it("does not prefetch intern rows, tabs or pages", async () => {
    const html = renderToStaticMarkup(<InternsView data={await getInternList({})} mock />);
    const links = prefetchOf(html, "/hr/interns");
    expect(links.length).toBeGreaterThan(3);
    expect(new Set(links)).toEqual(new Set(["false"]));
  });

  it("does not prefetch Needs you or hours rows on the overview", async () => {
    const html = renderToStaticMarkup(<OverviewView data={await getHrOverview()} />);
    const rows = [...prefetchOf(html, "/hr/reviews/"), ...prefetchOf(html, "/hr/interns/")];
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows)).toEqual(new Set(["false"]));
  });

  it("does not prefetch review rows or tabs", async () => {
    const html = renderToStaticMarkup(<ReviewsView data={await getReviewQueue({ tab: "you" })} />);
    const links = prefetchOf(html, "/hr/reviews");
    expect(links.length).toBeGreaterThan(1);
    expect(new Set(links)).toEqual(new Set(["false"]));
  });

  it("does not prefetch attendance rows", async () => {
    const html = renderToStaticMarkup(<AttendanceView data={await getAttendance({})} mock />);
    const rows = prefetchOf(html, "/hr/attendance?");
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows)).toEqual(new Set(["false"]));
  });

  it("does not prefetch audit record links", async () => {
    const html = renderToStaticMarkup(<AuditLogView data={await getAuditLog({})} />);
    const records = [...html.matchAll(/<td[^>]*><a href="[^"]*" data-prefetch="([^"]*)"/g)].map((match) => match[1]);
    expect(records.length).toBeGreaterThan(0);
    expect(new Set(records)).toEqual(new Set(["false"]));
  });
});
