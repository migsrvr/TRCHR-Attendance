import { Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { formatShortDate } from "@/lib/ui/format";
import { QR_KEYS_NOT_SET_MESSAGE, SCHEMA_BEHIND_MESSAGE } from "@/lib/ui/setup-messages";
import type { PolicyVersionVM } from "@/lib/ui/view-models";

/** Marks numbers as placeholders until HR confirms them (spec section 3). */
export function ExampleValuesBanner({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-btn bg-pend-bg px-4 py-3">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-pend" />
      <p className="text-[13px] leading-[19px]">
        <span className="font-semibold text-pend">Example values.</span> {children}
      </p>
    </div>
  );
}

/**
 * The database is behind the code: a migration was not applied before this
 * version deployed. HR cannot fix it, so the notice sends them to IT.
 */
export function SchemaBehindNotice({ detail }: { detail?: string }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-btn bg-attn-bg px-4 py-3">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-attn" />
      <p className="text-[13px] leading-[19px]">
        <span className="font-semibold text-attn">{SCHEMA_BEHIND_MESSAGE}</span>
        {detail ? ` ${detail}` : ""}
      </p>
    </div>
  );
}

/** Print pages when no poster can be signed because the QR keys are missing or unusable. */
export function QrKeysMissingNotice() {
  return (
    <p role="alert" className="rounded-btn bg-attn-bg px-4 py-3 text-sm font-semibold text-attn">
      {QR_KEYS_NOT_SET_MESSAGE} No poster can be printed until they are.
    </p>
  );
}

/** "Sep 1 onward" or "Jul 1 – Aug 31". */
export function versionRange(version: PolicyVersionVM): string {
  return version.toIso ? `${formatShortDate(version.fromIso)} – ${formatShortDate(version.toIso)}` : `${formatShortDate(version.fromIso)} onward`;
}
