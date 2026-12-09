"use client";

import { ErrorPanel } from "@/components/shell/error-panel";

export default function ErrorBoundary({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
      <ErrorPanel error={error} retry={retry} home={{ href: "/", label: "Go to home" }} />
    </main>
  );
}
