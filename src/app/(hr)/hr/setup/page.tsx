import type { Metadata } from "next";
import { headers } from "next/headers";

import { HrShell } from "@/components/shell/hr-shell";
import { OfficeSetupView } from "@/components/views/hr/office-setup-view";
import { isMockModeEnabled } from "@/lib/auth/session";
import { clientIpFrom } from "@/lib/http/client-ip";
import { getHrShell, getOfficeSetup } from "@/lib/ui/queries/hr";

export const metadata: Metadata = {
  title: "Office and QR · Top Realty HR",
};

export default async function HrOfficeSetupPage() {
  const [shell, data, requestHeaders] = await Promise.all([getHrShell(), getOfficeSetup(), headers()]);
  const currentIp = clientIpFrom({ headers: requestHeaders });
  return (
    <HrShell shell={shell} active="office" title="Office and QR">
      <OfficeSetupView data={currentIp ? { ...data, currentIp } : data} mock={isMockModeEnabled()} allow={shell.allow} />
    </HrShell>
  );
}
