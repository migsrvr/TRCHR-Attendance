import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AddInternDialog } from "@/components/views/hr/add-intern-dialog";
import { InternProfileView } from "@/components/views/hr/intern-profile-view";
import { InternsView } from "@/components/views/hr/interns-view";
import { getInternList, getInternProfile } from "@/lib/ui/queries/hr";

// Account actions use the app router after a delete; these renders have none.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }));

describe("InternsView", () => {
  it("confirms a delete after HR is sent back to the list", async () => {
    const html = renderToStaticMarkup(<InternsView data={await getInternList({})} mock notice="deleted" />);
    expect(html).toMatch(/role="status"[^>]*>[^<]*Intern deleted/);
  });

  it("shows account tabs as links with counts, the current one marked", async () => {
    const html = renderToStaticMarkup(<InternsView data={await getInternList({})} mock />);
    expect(html).toContain("Intern directory");
    expect(html).toMatch(/aria-current="page"[^>]*>All<span[^>]*>37<\/span>/);
    expect(html).toContain('href="/hr/interns?tab=pending"');
    expect(html).toMatch(/Setup pending<span[^>]*>3<\/span>/);
  });

  it("gives pending rows a Resend button and mutes disabled rows", async () => {
    const html = renderToStaticMarkup(<InternsView data={await getInternList({})} mock />);
    expect(html).toContain("Link sent Oct 18");
    expect(html).toMatch(/<button[^>]*>Resend<\/button>/);
    expect(html).toContain("Records kept");
    expect(html).toMatch(/text-muted-foreground[^>]*>Joel Navarro</);
    expect(html).toContain('href="/hr/interns/ana-reyes"');
    // Pending names aren't links; the row menu offers a way to fix a mistyped invite.
    expect(html).not.toMatch(/<a[^>]*>Rina Mendoza</);
    expect(html).toMatch(/href="\/hr\/interns\/rina-mendoza"[^>]*>Fix name or email</);
    expect(html).toContain("312h 30m / 486h");
    expect(html).toContain("Starts Oct 26 · 486h required");
    expect(html).toContain('aria-label="More actions for Ana Reyes"');
  });

  it("still offers Resend when an intern's setup email was never sent", async () => {
    const data = await getInternList({ tab: "pending" });
    const rows = data.rows.map(({ setupLinkSentIso: _sent, ...row }) => row);
    const html = renderToStaticMarkup(<InternsView data={{ ...data, rows }} mock />);
    expect(html).not.toContain("Link sent");
    expect(html).toContain("Link not sent");
    expect(html).toMatch(/<button[^>]*>Resend<\/button>/);
  });

  it("has labelled search and department filters and an Add intern button", async () => {
    const html = renderToStaticMarkup(<InternsView data={await getInternList({ query: "ana" })} mock />);
    expect(html).toMatch(/<form[^>]*role="search"/);
    expect(html).toContain('value="ana"');
    expect(html).toContain("Search name or email");
    expect(html).toMatch(/<select[^>]*name="department"/);
    expect(html).toContain("Add intern");
  });

  it("explains an empty result", async () => {
    const html = renderToStaticMarkup(<InternsView data={await getInternList({ query: "zzz" })} mock />);
    expect(html).toContain("No interns match");
  });
});

describe("AddInternDialog", () => {
  it("labels every field and never promises a password by email", async () => {
    const data = await getInternList({});
    const html = renderToStaticMarkup(
      <AddInternDialog departments={data.departments} officeLabel={data.officeLabel} defaultRequiredMinutes={29160} mock />,
    );
    for (const id of ["intern-name", "intern-email", "intern-department", "intern-hours", "intern-start", "intern-end"]) {
      expect(html).toContain(`for="${id}"`);
    }
    expect(html).toContain('value="486"');
    expect(html).toContain("Passwords are never sent by email");
    expect(html).toContain("Create and send link");
    expect(html).toContain("<dialog");
  });
});

describe("InternProfileView", () => {
  it("shows live status, hours and pace from the shared helpers", async () => {
    const html = renderToStaticMarkup(<InternProfileView data={(await getInternProfile("ana-reyes"))!} mock />);
    expect(html).toContain("Ana Reyes");
    expect(html).toContain("since 08:57");
    expect(html).toContain("312h 30m");
    expect(html).toContain("173h 30m");
    expect(html).toMatch(/About <span[^>]*>6h 00m<\/span> a workday/);
    expect(html).toContain("1 pending correction could add 8h 01m once decided.");
  });

  it("lists the last 7 days with the held Oct 15 marked", async () => {
    const html = renderToStaticMarkup(<InternProfileView data={(await getInternProfile("ana-reyes"))!} mock />);
    expect(html).toContain("Thu, Oct 15");
    expect(html).toContain("Overdue (3+ days)");
    expect(html).toContain('href="/hr/reviews/corr-oct15"');
    expect(html).toContain("23h 32m");
    expect(html).toContain("approved correction");
  });

  it("puts destructive account actions in crimson outline", async () => {
    const html = renderToStaticMarkup(<InternProfileView data={(await getInternProfile("ana-reyes"))!} mock />);
    expect(html).toMatch(/<button[^>]*border-secondary[^>]*text-secondary[^>]*>Disable account<\/button>/);
    expect(html).toContain("Sign out all devices");
    expect(html).toContain("Attendance and review history are kept.");
  });

  it("offers Delete intern behind a dialog that needs the intern's name typed", async () => {
    const html = renderToStaticMarkup(<InternProfileView data={(await getInternProfile("ana-reyes"))!} mock />);
    expect(html).toMatch(/<button[^>]*border-secondary[^>]*>Delete intern<\/button>/);
    const dialog = html.slice(html.indexOf('aria-labelledby="delete-title"'));
    expect(dialog).toContain("Delete Ana Reyes?");
    expect(dialog).toContain("can&#x27;t be undone");
    expect(dialog).toContain("leave all DTR reports");
    expect(dialog).toMatch(/<label[^>]*for="delete-confirm-name"/);
    expect(dialog).toMatch(/<input[^>]*id="delete-confirm-name"/);
    expect(dialog).toMatch(/<button[^>]*disabled=""[^>]*>Delete intern<\/button>/);
  });

  it("lists refused scans with the reason, distance and accuracy", async () => {
    const html = renderToStaticMarkup(<InternProfileView data={(await getInternProfile("ana-reyes"))!} mock />);
    expect(html).toContain("Refused scans");
    expect(html).toContain("Location not precise enough");
    expect(html).toContain("48 m · ±31 m");
  });

  it("calls them refused scans in the stats too", async () => {
    const html = renderToStaticMarkup(<InternProfileView data={(await getInternProfile("ana-reyes"))!} mock />);
    expect(html).not.toContain("Rejected scans");
    expect(html.match(/Refused scans/g)?.length).toBe(2);
  });

  it("says how much pending corrections could add", async () => {
    const data = (await getInternProfile("ana-reyes"))!;
    const html = renderToStaticMarkup(
      <InternProfileView data={{ ...data, hours: { ...data.hours, pendingCorrections: 1, pendingCreditMinutes: 420 } }} mock />,
    );
    expect(html).toContain("1 pending correction could add 7h 00m");
  });

  it("works for an intern without detailed records", async () => {
    const html = renderToStaticMarkup(<InternProfileView data={(await getInternProfile("bea-santos"))!} mock />);
    expect(html).toContain("Bea Santos");
    expect(html).toContain("No attendance in the last 7 days");
  });
});
