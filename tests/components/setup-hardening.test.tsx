import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { OfficeSetupView } from "@/components/views/hr/office-setup-view";
import { PoliciesView } from "@/components/views/hr/policies-view";
import { PolicyEditor } from "@/components/views/hr/policy-editor";
import { SchemaBehindNotice } from "@/components/views/hr/setup-shared";
import { getOfficeSetup, getPolicies } from "@/lib/ui/queries/hr";
import type { PolicyVersionVM } from "@/lib/ui/view-models";

const draft = ({
  rules,
  ...patch
}: Partial<Omit<PolicyVersionVM, "rules">> & { rules?: Partial<PolicyVersionVM["rules"]> } = {}): PolicyVersionVM => ({
  version: 4,
  state: "DRAFT",
  fromIso: "2026-12-20",
  toIso: null,
  sessionsUsing: 0,
  ...patch,
  rules: {
    workdays: [1, 2, 3, 4, 5],
    start: "09:00",
    end: "18:00",
    breakMinutes: 60,
    breakWindow: { start: "12:00", end: "14:00" },
    gapCountsTowardBreak: true,
    capMinutes: 480,
    rounding: "none",
    ...rules,
  },
});

const editor = (version: PolicyVersionVM) =>
  renderToStaticMarkup(
    <PolicyEditor draft={version} base={null} example={[{ start: "09:00", end: "18:00" }]} timeZone="Asia/Manila" todayIso="2026-12-09" mock />,
  );

describe("Policy editor edge cases", () => {
  it("does not crash on an empty time; names the field and blocks saving", () => {
    const html = editor(draft({ rules: { start: "" } }));
    expect(html).toContain("Enter a start and end time.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save draft/);
    expect(html).toContain("Fix the fields above to see the example.");
  });

  it("does not crash on a stored window that ends at midnight (24:00)", () => {
    const html = editor(draft({ rules: { end: "24:00" } }));
    expect(html).not.toContain("Enter a start and end time.");
    expect(html).toContain("Ends at midnight");
  });

  it("moves a start of today or earlier to tomorrow", () => {
    expect(editor(draft({ fromIso: "2026-12-09" }))).toMatch(/type="date"[^>]*value="2026-12-10"/);
    expect(editor(draft({ fromIso: "2026-11-01" }))).toMatch(/type="date"[^>]*value="2026-12-10"/);
    expect(editor(draft({ fromIso: "2026-12-20" }))).toMatch(/type="date"[^>]*value="2026-12-20"/);
    expect(editor(draft())).toMatch(/type="date"[^>]*min="2026-12-10"/);
  });
});

describe("Policy versions that have not started yet", () => {
  it("are marked Scheduled with their start date, not Superseded", async () => {
    const data = await getPolicies();
    const scheduled: PolicyVersionVM = { ...data.versions[1]!, version: 5, state: "SCHEDULED", fromIso: "2026-12-10", toIso: null };
    const html = renderToStaticMarkup(
      <PoliciesView data={{ ...data, versions: [scheduled, ...data.versions], selected: scheduled }} mock />,
    );
    expect(html).toContain("Scheduled");
    expect(html).toContain("Starts Dec 10");
    expect(html).toContain("Version 5 · scheduled");
  });
});

describe("Setup when the database is behind the code", () => {
  it("says so on Office and QR and turns off the Wi-Fi list", async () => {
    const data = await getOfficeSetup();
    const html = renderToStaticMarkup(<OfficeSetupView data={{ ...data, schemaBehind: true }} mock />);
    expect(html).toContain("The database needs an update. Tell IT.");
    expect(html).toMatch(/<textarea[^>]*id="office-networks"[^>]*disabled=""|<textarea[^>]*disabled=""[^>]*id="office-networks"/);
  });

  it("has a notice for pages that cannot load at all", () => {
    expect(renderToStaticMarkup(<SchemaBehindNotice />)).toContain("The database needs an update. Tell IT.");
  });
});
