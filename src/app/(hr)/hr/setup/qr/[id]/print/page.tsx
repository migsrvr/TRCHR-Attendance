import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { QrPrint } from "@/components/views/hr/qr-print";
import { QrKeysMissingNotice } from "@/components/views/hr/setup-shared";
import { requirePageStaff } from "@/lib/auth/session";
import { isAppErrorCode } from "@/lib/http/errors";
import { formatLongDate } from "@/lib/ui/format";
import { getCheckpointPrint } from "@/lib/ui/queries/hr";

type Params = Promise<{ id: string }>;

export const metadata: Metadata = {
  title: "Print QR code · Top Realty HR",
};

/** One printable poster per checkpoint code, posted at the entrance for the month. */
export default async function QrPrintPage({ params }: { params: Params }) {
  // Layouts render in parallel with pages, so the page guards its own data.
  await requirePageStaff("/hr/setup", { action: "edit_setup", fallback: "/hr/setup" });
  let data: Awaited<ReturnType<typeof getCheckpointPrint>>;
  try {
    data = await getCheckpointPrint((await params).id);
  } catch (error) {
    if (!isAppErrorCode(error, "QR_KEYS_NOT_SET")) throw error;
    return (
      <main className="mx-auto flex min-h-screen max-w-xl flex-col items-start gap-6 bg-white px-6 py-10 text-foreground">
        <Link href="/hr/setup" className="text-sm font-semibold text-primary hover:underline">
          ← Back to Office and QR
        </Link>
        <QrKeysMissingNotice />
      </main>
    );
  }
  if (!data) notFound();
  const { checkpoint } = data;
  const word = checkpoint.action === "IN" ? "Time in" : "Time out";
  const fileName = `top-realty-${checkpoint.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${checkpoint.action.toLowerCase()}-v${checkpoint.codeVersion}.svg`;

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center gap-6 bg-white px-6 py-10 text-center text-foreground print:min-h-0 print:py-6">
      <Link href="/hr/setup" className="self-start text-sm font-semibold text-primary hover:underline print:hidden">
        ← Back to Office and QR
      </Link>
      <div>
        <p className="font-heading text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
          {data.officeName} · Intern Attendance
        </p>
        <p className="mt-2 font-heading text-6xl font-bold uppercase leading-none tracking-[0.02em]">
          {checkpoint.action}
        </p>
        <p className="mt-2 text-xl font-semibold">
          {word} · {checkpoint.name}
        </p>
      </div>
      {data.token ? (
        <QrPrint token={data.token} label={`${word} at ${checkpoint.name}`} fileName={fileName} />
      ) : (
        <p role="alert" className="rounded-btn bg-attn-bg px-4 py-3 text-sm font-semibold text-attn">
          This code has expired. Rotate first, then print the new poster.
        </p>
      )}
      <p className="max-w-sm text-base leading-6">
        Scan with the attendance app on your phone {checkpoint.action === "IN" ? "when you arrive" : "when you leave"}. Only{" "}
        {data.officeName} interns inside the office area can use this code.
      </p>
      <p className="rounded-chip border border-border px-3 py-1 font-mono text-xs font-medium text-foreground">
        {checkpoint.action} · v{checkpoint.codeVersion}
        {checkpoint.expiresIso
          ? ` · valid until ${formatLongDate(checkpoint.expiresIso).replace(/^\w+, /, "")}`
          : ""}
      </p>
    </main>
  );
}
