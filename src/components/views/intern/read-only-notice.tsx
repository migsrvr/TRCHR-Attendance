import { ButtonLink } from "@/components/ui/button";

/** Shown instead of scanning or new requests once an internship is complete. */
export function ReadOnlyNotice() {
  return (
    <div className="flex flex-col gap-4 p-4">
      <section className="rounded-card border border-border bg-card p-5 shadow-card">
        <h1 className="font-heading text-[22px] font-bold uppercase leading-7 tracking-[0.01em]">
          Your internship is complete
        </h1>
        <p className="mt-2 text-sm leading-[21px] text-muted-foreground">
          You can still view your history and corrections. Scanning and new requests are closed. If that&apos;s wrong, tell HR.
        </p>
      </section>
      <ButtonLink href="/history" size="lg" variant="outline" className="w-full font-medium">
        View history
      </ButtonLink>
    </div>
  );
}
