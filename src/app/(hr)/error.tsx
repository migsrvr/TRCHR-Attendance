"use client";

import { ErrorPanel } from "@/components/shell/error-panel";

/**
 * Errors on HR pages. Shown inside the HR layout; the sidebar is drawn by each
 * page from server data, so a link back to Overview stands in for it.
 */
export default function HrError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-content flex-col justify-center p-4 sm:p-8">
      <ErrorPanel error={error} retry={retry} home={{ href: "/hr", label: "Back to Overview" }} />
    </main>
  );
}
