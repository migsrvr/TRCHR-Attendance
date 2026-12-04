import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { HrShell } from "@/components/shell/hr-shell";
import { ReviewDetailView } from "@/components/views/hr/review-detail-view";
import { isMockModeEnabled, requirePageStaff } from "@/lib/auth/session";
import { formatShortDate } from "@/lib/ui/format";
import { getHrShell, getReviewDetail } from "@/lib/ui/queries/hr";

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  // Metadata runs on its own, so it needs its own guard before reading records.
  await requirePageStaff("/hr/reviews");
  const detail = await getReviewDetail((await params).id);
  return { title: detail ? `${detail.internName} · ${formatShortDate(detail.dateIso)} · Top Realty HR` : "Review · Top Realty HR" };
}

export default async function HrReviewDetailPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [shell, detail] = await Promise.all([getHrShell(), getReviewDetail(id)]);
  if (!detail) notFound();

  const mock = isMockModeEnabled();
  return (
    <HrShell
      shell={shell}
      active="reviews"
      title={`${detail.internName} · ${formatShortDate(detail.dateIso)}`}
      breadcrumb={{ href: "/hr/reviews", label: "Reviews" }}
    >
      <ReviewDetailView data={detail} mock={mock} initialConflict={mock && query.conflict === "1"} allow={shell.allow} />
    </HrShell>
  );
}
