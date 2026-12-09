"use client";

import { ErrorPanel } from "@/components/shell/error-panel";

/** Errors on intern pages, shown inside the intern layout. */
export default function InternError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center p-6">
      <ErrorPanel error={error} retry={retry} home={{ href: "/dashboard", label: "Back to home" }} />
    </main>
  );
}
