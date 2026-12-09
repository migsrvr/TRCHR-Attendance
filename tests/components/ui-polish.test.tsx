import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import PrivacyPage from "@/app/privacy/page";
import { InternShell } from "@/components/shell/intern-shell";
import { AttendanceView } from "@/components/views/hr/attendance-view";
import { PeriodFields } from "@/components/views/hr/period-fields";
import { CorrectionDetailView } from "@/components/views/intern/correction-detail-view";
import { ScanSelfieView } from "@/components/views/intern/scan-selfie-view";
import { getAttendance } from "@/lib/ui/queries/hr";
import { getCorrectionDetail } from "@/lib/ui/queries/intern";

// The correction thread refreshes through the app router; these renders have none.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const noop = () => {};

/** The class attribute captured by `pattern` (its first group). */
function classOf(html: string, pattern: RegExp): string {
  const match = html.match(pattern);
  if (!match) throw new Error(`no match for ${pattern}`);
  return match[1] ?? "";
}

describe("tap targets on phones are at least 44 px", () => {
  it("intern Sign out icon button", () => {
    const html = renderToStaticMarkup(
      <InternShell initials="AR">
        <p>content</p>
      </InternShell>,
    );
    expect(classOf(html, /<button[^>]*aria-label="Sign out"[^>]*class="([^"]*)"/)).toContain("size-11");
  });

  it("selfie step Cancel, with the card kept off the screen edges", () => {
    const html = renderToStaticMarkup(
      <ScanSelfieView
        action="TIME_IN"
        checkpointName="Main entrance · IN"
        intentId="11111111-1111-4111-8111-111111111111"
        wallPoster={null}
        cameraOff
        onConfirm={noop}
        onCancel={noop}
      />,
    );
    expect(classOf(html, /<button[^>]*class="([^"]*)"[^>]*>Cancel<\/button>/)).toContain("h-11");
    expect(html).toMatch(/^<div class="[^"]*\bp-4\b/);
  });

  it("correction detail Send a new request link", async () => {
    const detail = (await getCorrectionDetail("corr-oct15"))!;
    const html = renderToStaticMarkup(<CorrectionDetailView data={detail} mock />);
    expect(classOf(html, /<a[^>]*class="([^"]*)"[^>]*>Send a new request<\/a>/)).toContain("min-h-11");
  });

  it("privacy Back to sign in link", () => {
    const html = renderToStaticMarkup(<PrivacyPage />);
    expect(classOf(html, /<a[^>]*class="([^"]*)"[^>]*>Back to sign in<\/a>/)).toContain("min-h-11");
  });
});

describe("text that must not wrap", () => {
  it("keeps a scan's distance and its unit together in the session drawer", async () => {
    const html = renderToStaticMarkup(<AttendanceView data={await getAttendance({ session: "sess-luis-oct16" })} mock />);
    const distance = html.match(/<span class="([^"]*)">· \d+ m<\/span>/);
    expect(distance?.[1]).toContain("whitespace-nowrap");
  });

  it("keeps each DTR period choice on one line and lets the row wrap", () => {
    const html = renderToStaticMarkup(
      <PeriodFields period="month_to_date" from="2026-10-01" to="2026-10-19" todayIso="2026-10-19" error={null} />,
    );
    const labels = [...html.matchAll(/<label class="([^"]*)"><input type="radio"/g)].map((match) => match[1]);
    expect(labels).toHaveLength(4);
    for (const label of labels) expect(label).toContain("whitespace-nowrap");
    expect(html).toMatch(/<div class="[^"]*flex-wrap[^"]*"><label/);
  });
});
