"use client";

import { RefreshCw, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { Button, buttonClasses } from "@/components/ui/button";
import { errorReference } from "@/lib/ui/error-reference";

/**
 * What every error screen shows: a short message, the reference HR or IT can
 * match to the server log, Try again, and a way back to the section's home.
 */
export function ErrorPanel({
  error,
  retry,
  home,
}: {
  error: unknown;
  retry: () => void;
  home?: { readonly href: string; readonly label: string };
}) {
  const reference = errorReference(error);
  return (
    <div role="alert" className="flex max-w-md flex-col items-start gap-4">
      <span className="flex size-12 items-center justify-center rounded-full bg-attn-bg text-attn">
        <TriangleAlert aria-hidden="true" className="size-6" />
      </span>
      <h1 className="font-heading text-2xl font-bold uppercase tracking-[0.01em]">Something went wrong</h1>
      <p className="text-sm leading-[21px] text-muted-foreground">
        We couldn&apos;t load this page right now. Your saved attendance records were not affected.
      </p>
      {reference ? (
        <p className="font-mono text-xs font-medium text-muted-foreground">
          {reference}. Give this to HR or IT if it keeps happening.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => retry()}>
          <RefreshCw aria-hidden="true" />
          Try again
        </Button>
        {home ? (
          <Link href={home.href} className={buttonClasses({ variant: "outline" })}>
            {home.label}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
