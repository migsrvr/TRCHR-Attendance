import type { Metadata } from "next";
import { headers } from "next/headers";

import { HrShell } from "@/components/shell/hr-shell";
import { OfficeSetupView } from "@/components/views/hr/office-setup-view";
import { SchemaBehindNotice } from "@/components/views/hr/setup-shared";
import { isMockModeEnabled } from "@/lib/auth/session";
import { loadUnlessSchemaBehind } from "@/lib/db/schema-errors";
import { clientIpFrom } from "@/lib/http/client-ip";
import { getHrShell, getOfficeSetup } from "@/lib/ui/queries/hr";

export const metadata: Metadata = {
  title: "Office and QR · Top Realty HR",
};

export default async function HrOfficeSetupPage() {
  const [shell, loaded, requestHeaders] = await Promise.all([
    getHrShell(),
    loadUnlessSchemaBehind(getOfficeSetup()),
    headers(),
  ]);
  if ("schemaBehind" in loaded) {
    return (
      <HrShell shell={shell} active="office" title="Office and QR">
        <SchemaBehindNotice />
      </HrShell>
    );
  }
  const data = loaded.data;
  const currentIp = clientIpFrom({ headers: requestHeaders });
  return (
    <HrShell shell={shell} active="office" title="Office and QR">
      <OfficeSetupView data={currentIp ? { ...data, currentIp } : data} mock={isMockModeEnabled()} allow={shell.allow} />
    </HrShell>
  );
}
