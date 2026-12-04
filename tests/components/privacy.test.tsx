import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import PrivacyPage from "@/app/privacy/page";
import { AccountActions } from "@/components/views/hr/account-actions";
import { SetPasswordForm } from "@/components/views/auth/set-password-form";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";

// Account actions use the app router after a delete; these renders have none.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }));

const link = { email: "rina@school.edu.ph", firstName: "Rina", expiresLabel: "Oct 25", purpose: "setup" as const };

describe("privacy notice", () => {
  it("lists what is collected and its version", () => {
    const html = renderToStaticMarkup(<PrivacyPage />);
    for (const text of ["selfie", "wall code", "location", "device", "IP address", "90 days", "backup copies", PRIVACY_NOTICE_VERSION]) {
      expect(html).toContain(text);
    }
  });

  it("asks interns, not HR, to agree before setting a password", () => {
    const intern = renderToStaticMarkup(<SetPasswordForm link={{ ...link, role: "INTERN" }} token="t" mock />);
    expect(intern).toContain('type="checkbox"');
    expect(intern).toContain('href="/privacy"');
    const hr = renderToStaticMarkup(<SetPasswordForm link={{ ...link, role: "HR" }} token="t" mock />);
    expect(hr).not.toContain('type="checkbox"');
  });
});

describe("password reset", () => {
  it("is offered for active accounts only", () => {
    const active = renderToStaticMarkup(<AccountActions internId="1" name="Rina" status="ACTIVE" mock />);
    expect(active).toContain("Send password reset link");
    const disabled = renderToStaticMarkup(<AccountActions internId="1" name="Rina" status="DISABLED" mock />);
    expect(disabled).not.toContain("Send password reset link");
  });
});
