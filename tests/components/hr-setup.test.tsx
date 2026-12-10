import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AuditLogView } from "@/components/views/hr/audit-log-view";
import { DepartmentsView } from "@/components/views/hr/departments-view";
import { HolidaysView } from "@/components/views/hr/holidays-view";
import { OfficeSetupView } from "@/components/views/hr/office-setup-view";
import { PoliciesView } from "@/components/views/hr/policies-view";
import { allowedFor } from "@/lib/auth/permissions";
import { getAuditLog, getDepartments, getHolidaysSetup, getOfficeSetup, getPolicies } from "@/lib/ui/queries/hr";

describe("OfficeSetupView", () => {
  it("marks example values and has labelled radius and accuracy inputs", async () => {
    const html = renderToStaticMarkup(<OfficeSetupView data={await getOfficeSetup()} mock />);
    expect(html).toContain("Office and QR codes");
    expect(html).toContain("Example values.");
    expect(html).toContain('for="office-radius"');
    expect(html).toContain('for="office-accuracy"');
    expect(html).toMatch(/id="office-radius"[^>]*value="60"|value="60"[^>]*id="office-radius"/);
    expect(html).toContain("[LATITUDE], [LONGITUDE]");
    expect(html).toContain("clearly inside the office radius");
    expect(html).toContain("Max GPS margin of error");
    expect(html).toContain("Office Wi-Fi IP addresses");
    expect(html).toContain("signed QR poster code");
  });

  it("hides Example values banner in live mode once office settings have been saved", async () => {
    const data = await getOfficeSetup();
    const savedHtml = renderToStaticMarkup(
      <OfficeSetupView data={{ ...data, office: { ...data.office, settingsVersion: 2 } }} mock={false} />,
    );
    expect(savedHtml).not.toContain("Example values.");

    const defaultHtml = renderToStaticMarkup(
      <OfficeSetupView data={{ ...data, office: { ...data.office, settingsVersion: 1 } }} mock={false} />,
    );
    expect(defaultHtml).toContain("Example values.");
  });

  it("has a labelled office network field and offers the address HR is on now", async () => {
    const data = await getOfficeSetup();
    const html = renderToStaticMarkup(
      <OfficeSetupView data={{ ...data, office: { ...data.office, allowedNetworks: ["198.51.100.0/24"] }, currentIp: "203.0.113.7" }} mock />,
    );
    expect(html).toContain('<label for="office-networks"');
    expect(html).toContain("198.51.100.0/24");
    expect(html).toContain("Add this network (203.0.113.7)");
    expect(html).toContain("saved but flagged for HR");
  });

  it("does not offer the current address when it is already listed", async () => {
    const data = await getOfficeSetup();
    const html = renderToStaticMarkup(
      <OfficeSetupView data={{ ...data, office: { ...data.office, allowedNetworks: ["203.0.113.7"] }, currentIp: "203.0.113.7" }} mock />,
    );
    expect(html).not.toContain("Add this network");
  });

  it("summarises the active policy with a link to manage versions", async () => {
    const html = renderToStaticMarkup(<OfficeSetupView data={await getOfficeSetup()} mock />);
    expect(html).toContain("09:00–18:00");
    expect(html).toContain("Mon–Fri");
    expect(html).toContain("Held for review, no credit");
    expect(html).toContain('href="/hr/setup/policies"');
  });

  it("lists QR checkpoints with add, print all, rotate all, print, rotate, and revoke, revoked rows muted", async () => {
    const html = renderToStaticMarkup(<OfficeSetupView data={await getOfficeSetup()} todayIso="2026-10-19" mock />);
    expect(html).toContain("Add checkpoint");
    expect(html).toContain('href="/hr/setup/qr/print-all"');
    expect(html).toContain("Rotate all");
    expect(html).toContain('href="/hr/setup/qr/chk-main-in-v2/print"');
    expect(html.match(/Rotate code/g)).toHaveLength(2);
    expect(html.match(/>Revoke</g)).toHaveLength(2);
    expect(html).toContain("Revoked Sep 1");
    expect(html).toMatch(/data-revoked="true"[^>]*text-muted-foreground/);
    expect(html).toContain("Rotating revokes every printed copy of the old code immediately");
  });

  it("alerts HR when printed QR codes are expiring within 7 days or already expired", async () => {
    const setup = await getOfficeSetup();
    const soonHtml = renderToStaticMarkup(<OfficeSetupView data={setup} todayIso="2026-12-27" mock />);
    expect(soonHtml).toContain("Monthly QR rotation due soon.");
    expect(soonHtml).toContain("Expires in 4d");

    const expiredHtml = renderToStaticMarkup(<OfficeSetupView data={setup} todayIso="2027-01-02" mock />);
    expect(expiredHtml).toContain("Printed QR code expired.");
    expect(expiredHtml).toContain(">Expired<");
  });
});

describe("PoliciesView", () => {
  it("lists versions with Draft, Active and Replaced marks", async () => {
    const html = renderToStaticMarkup(<PoliciesView data={await getPolicies()} mock />);
    for (const label of ["Draft", "Active", "Replaced"]) expect(html).toContain(label);
    expect(html).toContain('href="/hr/setup/policies?version=2"');
    expect(html).toContain("1,214 sessions");
  });

  it("hides Example values banner in live mode once a newer policy version exists", async () => {
    const data = await getPolicies();
    const configuredHtml = renderToStaticMarkup(<PoliciesView data={data} mock={false} />);
    expect(configuredHtml).not.toContain("Example values.");

    const v1Only = data.versions.filter((v) => v.version === 1);
    const defaultHtml = renderToStaticMarkup(
      <PoliciesView data={{ ...data, versions: v1Only, selected: v1Only[0]!, base: null }} mock={false} />,
    );
    expect(defaultHtml).toContain("Example values.");
  });

  it("edits the draft, marks the changed rounding and works the example", async () => {
    const html = renderToStaticMarkup(<PoliciesView data={await getPolicies()} mock />);
    expect(html).toContain("Version 3 · draft");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Mon</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Sun</);
    expect(html).toContain("Changed · was “None, whole minutes”");
    expect(html).toContain("7h 57m");
    expect(html).toContain("7h 55m");
    expect(html).toContain("Publish version 3");
  });

  it("shows a locked version read-only", async () => {
    const html = renderToStaticMarkup(<PoliciesView data={await getPolicies(2)} mock />);
    expect(html).toContain("Version 2 · active");
    expect(html).toContain("locked");
    expect(html).not.toContain("Publish version");
    expect(html).not.toMatch(/<input[^>]*type="time"/);
  });
});

describe("DepartmentsView", () => {
  it("has no delete action, offers rename and reactivate, and a labelled add form", async () => {
    const html = renderToStaticMarkup(<DepartmentsView rows={await getDepartments()} mock />);
    expect(html).not.toMatch(/>\s*Delete\s*</i);
    expect(html.match(/>Rename</g)).toHaveLength(5);
    expect(html).toContain("Reactivate");
    expect(html).toContain("Inactive since Aug 1");
    expect(html).toContain("+1 setting up");
    expect(html).toContain('for="department-name"');
    expect(html).toContain("Departments can&#x27;t be deleted");
  });
});

describe("HolidaysView", () => {
  it("lists office holidays by year with PH preset loader, type badges, actions, and labelled add form", async () => {
    const html = renderToStaticMarkup(<HolidaysView data={await getHolidaysSetup()} mock />);
    expect(html).toContain("Holidays");
    expect(html).toContain("Load PH holidays for 2026");
    expect(html).toContain("17 holidays in 2026");
    expect(html).toContain("Independence Day");
    expect(html).toContain("Regular holiday");
    expect(html).toContain("Special non-working day");
    expect(html).toContain("Office closure");
    expect(html).toContain("Eid al-Fitr");
    expect(html).toContain('for="holiday-date"');
    expect(html).toContain('for="holiday-name"');
    expect(html).toContain('for="holiday-type"');
    expect(html).toContain(">Edit<");
    expect(html).toContain(">Delete<");
  });

  it("renders empty state when a year has no holidays and view-only notice for IT", async () => {
    const data = await getHolidaysSetup();
    const emptyHtml = renderToStaticMarkup(<HolidaysView data={{ ...data, holidays: [] }} mock />);
    expect(emptyHtml).toContain("No holidays listed for 2026");
    expect(emptyHtml).toContain("Load PH holidays for 2026");

    const itHtml = renderToStaticMarkup(<HolidaysView data={data} mock allow={allowedFor("IT")} />);
    expect(itHtml).toContain("View only.");
    expect(itHtml).not.toContain("Load PH holidays");
    expect(itHtml).not.toContain("Add holiday");
    expect(itHtml).not.toContain(">Edit<");
    expect(itHtml).not.toContain(">Delete<");
  });
});

describe("AuditLogView", () => {
  it("renders System in italic muted text and links records", async () => {
    const html = renderToStaticMarkup(<AuditLogView data={await getAuditLog({})} />);
    expect(html).toContain("Audit log");
    expect(html).toMatch(/italic[^"]*text-muted-foreground[^>]*>System</);
    expect(html).toContain('href="/hr/attendance?session=sess-luis-oct16"');
    expect(html).toContain("Showing 13 of 186 entries");
    expect(html).toMatch(/href="\/hr\/audit\/export"[^>]*download=""/);
  });

  it("expands a revision into a before and after grid", async () => {
    const html = renderToStaticMarkup(<AuditLogView data={await getAuditLog({})} />);
    expect(html).toMatch(/aria-expanded="false"[^>]*>Session revised/);
    expect(html).toContain("Before");
    expect(html).toContain("After");
    expect(html).toContain("c-7f3a-21e9");
    expect(html).toContain("Original scans, location coordinates and correction text aren");
  });
});
