"use client";

import { useState } from "react";

import { formatRange, periodRange, type DtrPeriod, type DtrPreset } from "@/lib/ui/dtr";
import { cn } from "@/lib/utils";

const OPTIONS: { value: DtrPeriod; label: string }[] = [
  { value: "month_to_date", label: "This month so far" },
  { value: "month", label: "Whole month" },
  { value: "last_month", label: "Last month" },
  { value: "custom", label: "Custom" },
];

const INPUT = "h-9 w-full rounded-btn border border-border bg-card px-3 text-[13px] text-foreground aria-[invalid=true]:border-attn";

/** "Oct 1–19" for a preset's hint; the year is in the report title. */
const shortRange = (range: { from: string; to: string }) => formatRange(range.from, range.to).replace(/, \d{4}/g, "");

/**
 * Period choices drawn as a segmented control (two per row when they fit;
 * a label never wraps, the row does), plus From/To dates. A
 * preset fills its dates from the office's today; editing a date switches to
 * Custom. Works without JavaScript too: the server works presets out itself.
 */
export function PeriodFields({
  period: initialPeriod,
  from: initialFrom,
  to: initialTo,
  todayIso,
  error,
}: {
  period: DtrPeriod;
  from: string;
  to: string;
  /** Today in the office time zone, never the browser's clock. */
  todayIso: string;
  error: string | null;
}) {
  const [period, setPeriod] = useState(initialPeriod);
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);

  function choose(next: DtrPeriod) {
    setPeriod(next);
    if (next !== "custom") {
      const range = periodRange(next, todayIso);
      setFrom(range.from);
      setTo(range.to);
    }
  }

  const hint = (value: DtrPeriod) => (value === "custom" ? "Pick dates" : shortRange(periodRange(value as DtrPreset, todayIso)));

  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2 text-[13px] font-semibold leading-[18px]">Period</legend>
      <div className="flex flex-wrap gap-1 rounded-btn bg-muted p-1">
        {OPTIONS.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex min-h-[44px] grow basis-[calc(50%-0.125rem)] cursor-pointer flex-col items-center justify-center whitespace-nowrap rounded-btnsm px-2 py-1 text-center text-[13px] leading-[16px] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
              period === option.value ? "bg-card font-semibold text-foreground shadow-card" : "font-medium text-muted-foreground",
            )}
          >
            <input
              type="radio"
              name="period"
              value={option.value}
              checked={period === option.value}
              onChange={() => choose(option.value)}
              className="sr-only"
            />
            {option.label}
            <span className="text-[11px] font-normal leading-[14px] text-muted-foreground">{hint(option.value)}</span>
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          From
          <input
            type="date"
            name="from"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPeriod("custom");
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "dtr-range-error" : undefined}
            className={INPUT}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          To
          <input
            type="date"
            name="to"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setPeriod("custom");
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "dtr-range-error" : undefined}
            className={INPUT}
          />
        </label>
      </div>
      {error ? (
        <p id="dtr-range-error" role="alert" className="text-xs font-medium leading-[18px] text-attn">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
