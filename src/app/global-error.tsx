"use client";

import { ErrorPanel } from "@/components/shell/error-panel";

import "./globals.css";

/**
 * Shown when the root layout itself fails. It replaces the whole document, so
 * it brings its own html, body, title and styles.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong · Top Realty Attendance</title>
        <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
          <ErrorPanel error={error} retry={retry} home={{ href: "/", label: "Go to home" }} />
        </main>
      </body>
    </html>
  );
}
