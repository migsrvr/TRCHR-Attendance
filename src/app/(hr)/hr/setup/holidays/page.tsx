import type { Metadata } from "next";

import { HrShell } from "@/components/shell/hr-shell";
import { HolidaysView } from "@/components/views/hr/holidays-view";
import { SchemaBehindNotice } from "@/components/views/hr/setup-shared";
import { isMockModeEnabled } from "@/lib/auth/session";
import { loadUnlessSchemaBehind } from "@/lib/db/schema-errors";
import { getHolidaysSetup, getHrShell } from "@/lib/ui/queries/hr";

export const metadata: Metadata = {
  title: "Holidays · Top Realty HR",
};

export default async function HrHolidaysPage() {
  const [shell, loaded] = await Promise.all([
    getHrShell(),
    loadUnlessSchemaBehind(getHolidaysSetup()),
  ]);
  if ("schemaBehind" in loaded) {
    return (
      <HrShell shell={shell} active="holidays" title="Holidays">
        <SchemaBehindNotice />
      </HrShell>
    );
  }
  return (
    <HrShell shell={shell} active="holidays" title="Holidays">
      <HolidaysView data={loaded.data} mock={isMockModeEnabled()} allow={shell.allow} />
    </HrShell>
  );
}
