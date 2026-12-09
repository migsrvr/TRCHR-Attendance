import type { Metadata } from "next";

import { HrShell } from "@/components/shell/hr-shell";
import { PoliciesView } from "@/components/views/hr/policies-view";
import { SchemaBehindNotice } from "@/components/views/hr/setup-shared";
import { isMockModeEnabled } from "@/lib/auth/session";
import { loadUnlessSchemaBehind } from "@/lib/db/schema-errors";
import { getHrShell, getPolicies } from "@/lib/ui/queries/hr";

export const metadata: Metadata = {
  title: "Policies · Top Realty HR",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function HrPoliciesPage({ searchParams }: { searchParams: SearchParams }) {
  const { version } = await searchParams;
  const [shell, loaded] = await Promise.all([
    getHrShell(),
    loadUnlessSchemaBehind(getPolicies(typeof version === "string" ? Number(version) : undefined)),
  ]);
  return (
    <HrShell shell={shell} active="policies" title="Policies">
      {"schemaBehind" in loaded ? (
        <SchemaBehindNotice />
      ) : (
        <PoliciesView data={loaded.data} mock={isMockModeEnabled()} allow={shell.allow} />
      )}
    </HrShell>
  );
}
