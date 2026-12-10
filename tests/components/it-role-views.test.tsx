/**
 * What an IT account sees: every HR page, read only, except account actions.
 * No decide, ask or retry buttons, no setup changes, no internship edits, and
 * no selfies. The same screens with HR's permissions keep them.
 */

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Account actions use the app router after a delete; these renders have none.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }));

import { AttendanceView } from "@/components/views/hr/attendance-view";
import { DepartmentsView } from "@/components/views/hr/departments-view";
import { HolidaysView } from "@/components/views/hr/holidays-view";
import { InternProfileView } from "@/components/views/hr/intern-profile-view";
import { InternsView } from "@/components/views/hr/interns-view";
import { OfficeSetupView } from "@/components/views/hr/office-setup-view";
import { PoliciesView } from "@/components/views/hr/policies-view";
import { ReviewDetailView } from "@/components/views/hr/review-detail-view";
import { allowedFor } from "@/lib/auth/permissions";
import {
  getAttendance,
  getDepartments,
  getHolidaysSetup,
  getInternList,
  getInternProfile,
  getOfficeSetup,
  getPolicies,
  getReviewDetail,
} from "@/lib/ui/queries/hr";

const IT = allowedFor("IT");
const HR = allowedFor("HR");
const PHOTO = "/api/v1/hr/scans/scan-1/photo?kind=selfie";

describe("IT views", () => {
  it("shows a correction without Approve, Jev retry or selfies", async () => {
    const detail = (await getReviewDetail("corr-oct15"))!;
    const withPhoto = { ...detail, evidence: detail.evidence.map((scan) => ({ ...scan, photoDataUrl: PHOTO })) };
    const it_ = renderToStaticMarkup(<ReviewDetailView data={withPhoto} mock allow={IT} />);
    expect(it_).not.toContain("Approve correction");
    expect(it_).toContain("Only HR can decide corrections.");
    expect(it_).not.toContain(PHOTO);
    expect(it_).toContain("Photo hidden");

    const hr = renderToStaticMarkup(<ReviewDetailView data={withPhoto} mock allow={HR} />);
    expect(hr).toContain("Approve correction");
    expect(hr).toContain(PHOTO);
  });

  it("shows attendance without selfies or Ask for a correction", async () => {
    const data = await getAttendance({ session: "sess-luis-oct16" });
    const selected = data.selected!;
    const withPhoto = {
      ...data,
      selected: { ...selected, canAskForCorrection: true, scans: selected.scans.map((scan) => ({ ...scan, photoDataUrl: PHOTO })) },
    };
    const it_ = renderToStaticMarkup(<AttendanceView data={withPhoto} mock allow={IT} />);
    expect(it_).not.toContain(PHOTO);
    expect(it_).toContain("Photo hidden");
    expect(it_).not.toMatch(/Ask \w+ for a correction/);

    const hr = renderToStaticMarkup(<AttendanceView data={withPhoto} mock allow={HR} />);
    expect(hr).toContain(PHOTO);
    expect(hr).toMatch(/Ask \w+ for a correction/);
  });

  it("lets IT manage the intern's account but not edit the internship", async () => {
    const profile = (await getInternProfile("ana-reyes"))!;
    const it_ = renderToStaticMarkup(<InternProfileView data={profile} mock allow={IT} />);
    expect(it_).toContain("Disable account");
    expect(it_).toContain("Delete intern");
    expect(it_).not.toContain("Edit internship");
    expect(renderToStaticMarkup(<InternProfileView data={profile} mock allow={HR} />)).toContain("Edit internship");

    const list = renderToStaticMarkup(<InternsView data={await getInternList({ tab: "pending" })} mock allow={IT} />);
    expect(list).not.toContain("Fix name or email");
    expect(list).toContain("Add intern");
  });

  it("shows office, policies and departments as view only", async () => {
    const office = renderToStaticMarkup(<OfficeSetupView data={await getOfficeSetup()} mock allow={IT} />);
    expect(office).toContain("View only. Only HR can change");
    expect(office).toMatch(/<fieldset disabled=""/);
    expect(office).not.toContain("Print all");
    expect(office).not.toContain("Add checkpoint");

    const policies = renderToStaticMarkup(<PoliciesView data={await getPolicies()} mock allow={IT} />);
    expect(policies).toContain("View only.");
    expect(policies).not.toContain("New draft");

    const departments = renderToStaticMarkup(<DepartmentsView rows={await getDepartments()} mock allow={IT} />);
    expect(departments).toContain("View only.");
    expect(departments).not.toContain("Add department");
    expect(departments).not.toContain(">Rename<");

    const holidays = renderToStaticMarkup(<HolidaysView data={await getHolidaysSetup()} mock allow={IT} />);
    expect(holidays).toContain("View only.");
    expect(holidays).not.toContain("Add holiday");
    expect(holidays).not.toContain("Load PH holidays");
    expect(holidays).not.toContain(">Edit<");
    expect(holidays).not.toContain(">Delete<");
  });
});
