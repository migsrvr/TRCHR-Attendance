import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HrTeamView } from "@/components/views/hr/hr-team-view";
import { getHrTeam } from "@/lib/ui/queries/hr";

describe("HrTeamView", () => {
  it("lists HR accounts with invite action, setup-link resend, and self-disable protection", async () => {
    const html = renderToStaticMarkup(<HrTeamView data={await getHrTeam()} mock />);
    expect(html).toContain("HR and IT team");
    expect(html).toContain("Add HR user");
    expect(html).toContain("hr@toprealty.ph");
    expect(html).toContain("Clarisse Villanueva");
    expect(html).toContain("Resend link");
    expect(html).toContain("Reactivate");
    expect(html).toContain("You cannot disable your own account");
  });

  it("says when a pending HR user's setup email was never sent", async () => {
    const data = await getHrTeam();
    const users = data.users.map(({ setupLinkSentIso: _sent, ...user }) => user);
    const html = renderToStaticMarkup(<HrTeamView data={{ ...data, users }} mock />);
    expect(html).not.toContain("Link sent");
    expect(html).toContain("Link not sent");
    expect(html).toContain("Resend link");
  });

  it("shows IT accounts to HR without actions, since only IT manages IT", async () => {
    const html = renderToStaticMarkup(<HrTeamView data={await getHrTeam()} mock />);
    const itRow = html.slice(html.indexOf("it@toprealty.ph"));
    expect(itRow.slice(0, itRow.indexOf("</tr>"))).toContain("Managed by IT");
    expect(itRow.slice(0, itRow.indexOf("</tr>"))).not.toContain("Disable");
    expect(html).not.toContain('name="staff-role"');
  });

  it("lets IT pick HR or IT when inviting", async () => {
    const data = await getHrTeam();
    const html = renderToStaticMarkup(
      <HrTeamView data={{ ...data, canInviteIt: true, users: data.users.map((user) => ({ ...user, canManage: true })) }} mock />,
    );
    expect(html).toContain("Add HR or IT user");
    expect(html.match(/name="staff-role"/g)).toHaveLength(2);
    expect(html).not.toContain("Managed by IT");
  });
});
