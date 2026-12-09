import type { Metadata } from "next";
import { Suspense } from "react";

import { HrShell } from "@/components/shell/hr-shell";
import { PageContentSkeleton } from "@/components/ui/section-skeleton";
import { OverviewView } from "@/components/views/hr/overview-view";
import { requirePageStaff } from "@/lib/auth/session";
import { getHrOverview, getHrShell } from "@/lib/ui/queries/hr";
import type { HrOverviewVM } from "@/lib/ui/view-models";

export const metadata: Metadata = {
  title: "Overview · Top Realty HR",
};

async function OverviewContent({ data }: { data: Promise<HrOverviewVM> }) {
  return <OverviewView data={await data} />;
}

export default async function HrOverviewPage() {
  // Sign-in first (shared with the frame); then the frame and the Overview load
  // together, and share the "waiting on HR" counts within this render.
  await requirePageStaff("/hr");
  const overview = getHrOverview();
  // If the frame fails the page shows its error; this keeps the Overview's from going unhandled.
  overview.catch(() => undefined);
  const shell = await getHrShell();
  return (
    <HrShell shell={shell} active="overview" title="Overview">
      <Suspense fallback={<PageContentSkeleton rows={5} />}>
        <OverviewContent data={overview} />
      </Suspense>
    </HrShell>
  );
}
