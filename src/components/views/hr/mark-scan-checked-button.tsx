"use client";

import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { createHttpAttendanceApi, createMockAttendanceApi } from "@/lib/attendance/api";

/** HR has looked at a flagged scan; it leaves Needs you. The hours already count. */
export function MarkScanCheckedButton({ scanId, mock }: { scanId: string; mock: boolean }) {
  const router = useRouter();
  const [api] = useState(() => (mock ? createMockAttendanceApi() : createHttpAttendanceApi()));
  const [state, setState] = useState<{ kind: "idle" | "saving" | "done" } | { kind: "failed"; message: string }>({ kind: "idle" });

  async function check() {
    if (state.kind === "saving") return;
    setState({ kind: "saving" });
    const result = await api.markScanChecked(scanId);
    if (!result.ok) {
      setState({ kind: "failed", message: result.message });
      return;
    }
    setState({ kind: "done" });
    router.refresh();
  }

  if (state.kind === "done") {
    return (
      <p role="status" className="text-xs font-medium text-settled">
        Marked checked.
      </p>
    );
  }
  return (
    <span className="flex flex-col items-start gap-1">
      <Button type="button" variant="outline" size="sm" onClick={check} aria-busy={state.kind === "saving"}>
        <Check aria-hidden="true" />
        {state.kind === "saving" ? "Saving…" : "Mark checked"}
      </Button>
      {state.kind === "failed" ? (
        <span role="alert" className="text-xs text-attn">
          {state.message}
        </span>
      ) : null}
    </span>
  );
}
