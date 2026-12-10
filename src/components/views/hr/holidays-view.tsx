"use client";

import { CalendarPlus, Download } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { ViewOnlyNote } from "@/components/views/hr/office-setup-view";
import { HR_ALLOWED, type Allowed } from "@/lib/auth/permissions";
import {
  HOLIDAY_TYPE_LABELS,
  HOLIDAY_TYPES,
  type HolidayTypeValue,
} from "@/lib/holidays/ph-presets";
import { createHttpSetupApi, createMockSetupApi } from "@/lib/setup/api";
import { formatShortDate } from "@/lib/ui/format";
import type { HolidaysSetupVM, HolidayVM } from "@/lib/ui/view-models";
import { cn } from "@/lib/utils";

const TH = "border-b border-border px-3 py-2.5 text-left text-xs font-semibold leading-4 text-muted-foreground";
const TD = "border-b border-hairline px-3 py-3 align-middle text-[13px] leading-[18px]";
const INPUT =
  "h-9 w-full rounded-btn border border-border bg-card px-3 text-[13px] text-foreground aria-[invalid=true]:border-attn";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function typeBadgeClasses(type: HolidayTypeValue): string {
  if (type === "REGULAR") {
    return "border-border bg-background text-foreground";
  }
  if (type === "SPECIAL_NON_WORKING") {
    return "border-pend/30 bg-pend-bg text-pend";
  }
  return "border-border bg-muted text-muted-foreground";
}

function validateFields(
  input: { date: string; name: string },
  rows: readonly HolidayVM[],
  exceptId?: string,
): { field: "date" | "name"; message: string } | null {
  const date = input.date.trim();
  if (!ISO_DATE.test(date)) {
    return { field: "date", message: "Choose a valid calendar date." };
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return { field: "date", message: "Choose a valid calendar date." };
  }
  const name = input.name.trim();
  if (name.length === 0) {
    return { field: "name", message: "Enter a holiday name." };
  }
  if (name.length > 100) {
    return { field: "name", message: "Keep the holiday name under 100 characters." };
  }
  if (rows.some((row) => row.id !== exceptId && row.date === date)) {
    return { field: "date", message: "A holiday is already listed on that date." };
  }
  return null;
}

function sortHolidays(list: readonly HolidayVM[]): HolidayVM[] {
  return [...list].sort((a, b) => a.date.localeCompare(b.date));
}

function pluralHolidays(count: number): string {
  return `${count} ${count === 1 ? "holiday" : "holidays"}`;
}

/** Office Holiday Calendar management under Setup: filter by year, load PH presets, add/edit/delete. */
export function HolidaysView({
  data,
  mock,
  allow = HR_ALLOWED,
}: {
  data: HolidaysSetupVM;
  mock: boolean;
  /** IT sees holidays read-only; only HR can add, edit, delete or load presets. */
  allow?: Allowed;
}) {
  const canEdit = allow.edit_setup;
  const [api] = useState(() =>
    mock ? createMockSetupApi({ existingHolidays: data.holidays }) : createHttpSetupApi(),
  );
  const [rows, setRows] = useState<HolidayVM[]>(() => sortHolidays(data.holidays));
  const [selectedYear, setSelectedYear] = useState<number>(data.defaultYear);
  const [editing, setEditing] = useState<{
    id: string;
    date: string;
    name: string;
    type: HolidayTypeValue;
    error: string | null;
  } | null>(null);
  const [deleting, setDeleting] = useState<HolidayVM | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<HolidayTypeValue>("REGULAR");
  const [addError, setAddError] = useState<{ field?: "date" | "name"; message: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const years = Array.from(
    new Set([
      ...data.availableYears,
      data.defaultYear,
      data.defaultYear + 1,
      ...rows.map((row) => Number(row.date.slice(0, 4))),
    ]),
  ).sort((a, b) => a - b);

  const yearRows = rows.filter((row) => row.date.startsWith(`${selectedYear}-`));

  async function handleLoadPresets() {
    setBusy("presets");
    setMessage(null);
    const result = await api.loadPhHolidays(selectedYear);
    setBusy(null);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    const { added, skipped, holidays: updatedYearRows } = result.value;
    setRows((current) =>
      sortHolidays([
        ...current.filter((row) => !row.date.startsWith(`${selectedYear}-`)),
        ...updatedYearRows,
      ]),
    );
    if (added === 0) {
      setMessage(`All ${skipped} Philippine holidays for ${selectedYear} are already listed.`);
    } else if (skipped === 0) {
      setMessage(`Added ${pluralHolidays(added)} for ${selectedYear}.`);
    } else {
      setMessage(`Added ${pluralHolidays(added)} for ${selectedYear} (${skipped} already listed were kept).`);
    }
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateFields({ date: newDate, name: newName }, rows);
    if (validation) {
      setAddError(validation);
      document.getElementById(validation.field === "date" ? "holiday-date" : "holiday-name")?.focus();
      return;
    }
    setAddError(null);
    setBusy("new");
    const result = await api.createHoliday({
      date: newDate.trim(),
      name: newName.trim(),
      type: newType,
    });
    setBusy(null);
    if (!result.ok) {
      setAddError({ message: result.message });
      return;
    }
    const created = result.value;
    setRows((current) => sortHolidays([...current, created]));
    const createdYear = Number(created.date.slice(0, 4));
    if (createdYear !== selectedYear) setSelectedYear(createdYear);
    setMessage(`Added ${created.name} (${formatShortDate(created.date)}).`);
    setNewDate("");
    setNewName("");
    setNewType("REGULAR");
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const validation = validateFields({ date: editing.date, name: editing.name }, rows, editing.id);
    if (validation) {
      setEditing({ ...editing, error: validation.message });
      return;
    }
    setBusy(editing.id);
    const result = await api.updateHoliday(editing.id, {
      date: editing.date.trim(),
      name: editing.name.trim(),
      type: editing.type,
    });
    setBusy(null);
    if (!result.ok) {
      setEditing({ ...editing, error: result.message });
      return;
    }
    const updated = result.value;
    setRows((current) => sortHolidays(current.map((row) => (row.id === updated.id ? updated : row))));
    setMessage(`Updated ${updated.name} (${formatShortDate(updated.date)}).`);
    setEditing(null);
  }

  async function handleDelete(target: HolidayVM) {
    setBusy(target.id);
    const result = await api.deleteHoliday(target.id);
    setBusy(null);
    setDeleting(null);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    setRows((current) => current.filter((row) => row.id !== target.id));
    setMessage(`Deleted ${target.name} (${formatShortDate(target.date)}).`);
  }

  return (
    <>
      <PageHeader
        title="Holidays"
        subtitle="Days excluded from workdays, pace, and attendance gaps on History and DTR. If an intern works on a holiday, their hours still count normally."
        actions={
          canEdit ? (
            <Button variant="outline" onClick={handleLoadPresets} aria-busy={busy === "presets"} disabled={busy !== null}>
              <Download aria-hidden="true" />
              {busy === "presets" ? "Loading…" : `Load PH holidays for ${selectedYear}`}
            </Button>
          ) : undefined
        }
      />
      {canEdit ? null : <ViewOnlyNote />}
      {message ? (
        <p role="status" className="rounded-btn bg-pend-bg px-4 py-2.5 text-[13px] leading-[19px]">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-start gap-5">
        <section
          aria-label="Office holidays"
          className="min-w-0 shrink grow-[2] basis-[520px] rounded-card border border-border bg-card shadow-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <label htmlFor="holidays-year" className="text-[13px] font-semibold leading-[18px]">
                Year
              </label>
              <select
                id="holidays-year"
                value={selectedYear}
                onChange={(event) => {
                  setSelectedYear(Number(event.target.value));
                  setEditing(null);
                }}
                className="h-8 rounded-btn border border-border bg-card px-2.5 font-mono text-[13px] text-foreground"
              >
                {years.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-muted-foreground">
              {pluralHolidays(yearRows.length)} in {selectedYear} · {data.officeName}
            </p>
          </div>

          {yearRows.length === 0 ? (
            <div className="flex flex-col items-start gap-3 px-5 py-8">
              <p className="text-sm font-semibold">No holidays listed for {selectedYear}</p>
              <p className="text-[13px] leading-[19px] text-muted-foreground">
                Load the standard Philippine nationwide holidays for {selectedYear}, or add an office closure manually.
              </p>
              {canEdit ? (
                <Button variant="outline" size="sm" onClick={handleLoadPresets} aria-busy={busy === "presets"} disabled={busy !== null}>
                  <Download aria-hidden="true" />
                  Load PH holidays for {selectedYear}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse">
                <thead>
                  <tr>
                    <th scope="col" className={cn(TH, "pl-5")}>
                      Date
                    </th>
                    <th scope="col" className={TH}>
                      Holiday
                    </th>
                    <th scope="col" className={TH}>
                      Type
                    </th>
                    <th scope="col" className={cn(TH, "pr-5 text-right")}>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {yearRows.map((row) => {
                    const isEditing = editing?.id === row.id;
                    if (isEditing && editing) {
                      return (
                        <tr key={row.id} className="bg-background/60">
                          <td colSpan={4} className={cn(TD, "px-5")}>
                            <form noValidate onSubmit={handleSaveEdit} className="flex flex-wrap items-center gap-2">
                              <label htmlFor={`edit-date-${row.id}`} className="sr-only">
                                Date for {row.name}
                              </label>
                              <input
                                id={`edit-date-${row.id}`}
                                type="date"
                                value={editing.date}
                                onChange={(event) => setEditing({ ...editing, date: event.target.value, error: null })}
                                className={cn(INPUT, "w-36 font-mono")}
                              />
                              <label htmlFor={`edit-name-${row.id}`} className="sr-only">
                                Name for {row.name}
                              </label>
                              <input
                                id={`edit-name-${row.id}`}
                                autoFocus
                                value={editing.name}
                                onChange={(event) => setEditing({ ...editing, name: event.target.value, error: null })}
                                className={cn(INPUT, "min-w-[160px] flex-1")}
                              />
                              <label htmlFor={`edit-type-${row.id}`} className="sr-only">
                                Type for {row.name}
                              </label>
                              <select
                                id={`edit-type-${row.id}`}
                                value={editing.type}
                                onChange={(event) =>
                                  setEditing({ ...editing, type: event.target.value as HolidayTypeValue, error: null })
                                }
                                className={cn(INPUT, "w-48")}
                              >
                                {HOLIDAY_TYPES.map((type) => (
                                  <option key={type} value={type}>
                                    {HOLIDAY_TYPE_LABELS[type]}
                                  </option>
                                ))}
                              </select>
                              <Button type="submit" size="sm" aria-busy={busy === row.id} disabled={busy !== null}>
                                Save
                              </Button>
                              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)}>
                                Cancel
                              </Button>
                              {editing.error ? (
                                <p className="basis-full text-xs font-medium text-attn">{editing.error}</p>
                              ) : null}
                            </form>
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={row.id} data-holiday-date={row.date}>
                        <td className={cn(TD, "whitespace-nowrap pl-5")}>
                          <span className="font-semibold">{formatShortDate(row.date, { weekday: true })}</span>
                          <span className="ml-2 font-mono text-xs text-muted-foreground">{row.date}</span>
                        </td>
                        <td className={cn(TD, "font-semibold")}>{row.name}</td>
                        <td className={TD}>
                          <span
                            className={cn(
                              "inline-flex items-center rounded-chip border px-2 py-0.5 text-[11px] font-medium",
                              typeBadgeClasses(row.type),
                            )}
                          >
                            {HOLIDAY_TYPE_LABELS[row.type]}
                          </span>
                        </td>
                        <td className={cn(TD, "pr-5 text-right")}>
                          {canEdit ? (
                            <span className="inline-flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setEditing({
                                    id: row.id,
                                    date: row.date,
                                    name: row.name,
                                    type: row.type,
                                    error: null,
                                  })
                                }
                              >
                                Edit
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeleting(row)}
                                className="text-secondary hover:bg-attn-bg"
                              >
                                Delete
                              </Button>
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p className="border-t border-hairline px-5 py-3 text-xs leading-[18px] text-muted-foreground">
            Movable Islamic holidays (Eid al-Fitr and Eid al-Adha) and local proclamations can be added manually once announced.
          </p>
        </section>

        {canEdit ? (
          <section
            aria-labelledby="add-holiday-title"
            className="min-w-0 shrink grow basis-[280px] rounded-card border border-border bg-card p-5 shadow-card"
          >
            <h3
              id="add-holiday-title"
              className="font-heading text-base font-semibold uppercase leading-[22px] tracking-[0.02em]"
            >
              Add holiday
            </h3>
            <p className="mt-1 text-xs leading-[18px] text-muted-foreground">
              Changes take effect right away in workdays, pace, History, and DTR reports.
            </p>
            <form noValidate onSubmit={handleAdd} className="mt-4 flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="holiday-date" className="text-[13px] font-semibold leading-[18px]">
                  Date
                </label>
                <input
                  id="holiday-date"
                  type="date"
                  value={newDate}
                  onChange={(event) => {
                    setNewDate(event.target.value);
                    setAddError(null);
                  }}
                  aria-invalid={addError?.field === "date" ? true : undefined}
                  aria-describedby={addError?.field === "date" ? "holiday-form-error" : undefined}
                  className={cn(INPUT, "font-mono")}
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="holiday-name" className="text-[13px] font-semibold leading-[18px]">
                  Name
                </label>
                <input
                  id="holiday-name"
                  value={newName}
                  onChange={(event) => {
                    setNewName(event.target.value);
                    setAddError(null);
                  }}
                  placeholder="Typhoon suspension"
                  aria-invalid={addError?.field === "name" ? true : undefined}
                  aria-describedby={addError?.field === "name" ? "holiday-form-error" : undefined}
                  className={INPUT}
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="holiday-type" className="text-[13px] font-semibold leading-[18px]">
                  Type
                </label>
                <select
                  id="holiday-type"
                  value={newType}
                  onChange={(event) => setNewType(event.target.value as HolidayTypeValue)}
                  className={INPUT}
                >
                  {HOLIDAY_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {HOLIDAY_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>

              {addError ? (
                <p id="holiday-form-error" className="text-xs font-medium text-attn">
                  {addError.message}
                </p>
              ) : null}

              <Button type="submit" className="mt-1" aria-busy={busy === "new"} disabled={busy !== null}>
                <CalendarPlus aria-hidden="true" />
                {busy === "new" ? "Adding…" : "Add holiday"}
              </Button>
            </form>
          </section>
        ) : null}
      </div>

      {deleting ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-holiday-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-foreground/40 p-4"
        >
          <div className="w-full max-w-[440px] rounded-card border border-border bg-card p-6 text-foreground shadow-[0_12px_32px_rgb(var(--foreground)/0.18)]">
            <h2
              id="delete-holiday-title"
              className="font-heading text-lg font-bold uppercase leading-6 tracking-[0.01em]"
            >
              Delete {deleting.name}?
            </h2>
            <p className="mt-2 text-sm leading-[21px] text-muted-foreground">
              {formatShortDate(deleting.date, { weekday: true })} will count as a regular workday again if it falls on a
              scheduled office workday. Any attendance recorded on that date is kept.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeleting(null)}>
                Cancel
              </Button>
              <Button
                variant="secondary"
                onClick={() => handleDelete(deleting)}
                aria-busy={busy === deleting.id}
                disabled={busy !== null}
              >
                {busy === deleting.id ? "Deleting…" : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
