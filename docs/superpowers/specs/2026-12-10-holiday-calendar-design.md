# Holiday Calendar Design

Date: 2026-12-10
Branch: `feat/holiday-calendar`

## Overview

Top Realty offices observe Philippine regular holidays, special non-working days, and occasional office closures (such as typhoon suspensions or company breaks). Previously, any holiday falling on a policy workday showed up as "No scans" in Intern History and DTR reports, counted against workdays and internship pace, and inflated correction SLA age.

This design introduces an office-scoped Holiday Calendar managed by HR under Setup.

## Data Model

### `HolidayType` enum
- `REGULAR` — Regular holiday (e.g., New Year's Day, Independence Day, Christmas Day).
- `SPECIAL_NON_WORKING` — Special non-working day (e.g., Ninoy Aquino Day, All Saints' Day).
- `OFFICE_CLOSURE` — Office closure (e.g., typhoon suspension, building maintenance, company break).

### `Holiday` (`holiday` table)
- `id`: UUID primary key.
- `office_id`: UUID foreign key to `office(id)` (`ON DELETE RESTRICT`).
- `date`: PostgreSQL `DATE` (`YYYY-MM-DD`, full-day calendar date in the office calendar).
- `name`: Display name (trimmed, non-empty, max 100 characters).
- `type`: `HolidayType`, default `REGULAR`.
- `created_by_id`: Nullable UUID foreign key to `user(id)` (`ON DELETE SET NULL`).
- `created_at` / `updated_at`: `TIMESTAMPTZ(6)` timestamps.
- Unique constraint on `(office_id, date)` (`holiday_office_id_date_key`).
- Index on `(office_id, date)` (`holiday_office_id_date_idx`).

Migration: `prisma/migrations/0006_office_holidays/migration.sql`, registered in `EXPECTED_MIGRATIONS`.

## Attendance, Workday, and UI Behavior

### Unworked holidays
- Excluded from workday math (`isWorkday`, `workdaysBetween`, `workdaysSoFar`, `paceDeltaMinutes`) and correction review SLA (`ageWorkdays`).
- Intern History & DTR / CSV export: rendered as a muted `Holiday · <Name>` row instead of "No scans" / "No attendance", with no correction button.
- Intern Home & HR Overview: displays a quiet `Today is a holiday · <Name>` banner when today (in the office time zone) is a configured holiday.

### Worked holidays
- Interns are never blocked from scanning or submitting corrections on a holiday.
- Actual hours rendered on a holiday are credited normally under the policy in effect (0 auto-credit for unworked holidays).
- Attendance rows with sessions on a holiday still note the holiday name on the row.

### Retroactive edits
- HR may add, edit, or delete past, present, or future holidays.
- Because workday math, History, DTR, pace, and SLA are derived from the holiday list, retroactive changes take effect immediately across views and reports (cache invalidated immediately with `expire: 0`).
- Every create, update, delete, and preset load is recorded in the append-only audit log.

## Permissions & Audit

- **HR** (`edit_setup`): create, edit, delete holidays, and run the one-click Philippine holiday preset loader for any year (2020–2100).
- **IT** (`view_hr`): read-only access to the Holidays list and API `GET /api/v1/hr/holidays`.
- **Interns**: no write access; observe holiday rows in History and the quiet banner on Home.
- **Audit events** (category: `office`, link: `/hr/setup/holidays`, resource type: `holiday`):
  - `holiday.created` — Added holiday
  - `holiday.updated` — Updated holiday
  - `holiday.deleted` — Deleted holiday
  - `holiday.presets_loaded` — Loaded PH holidays (records `{ year, added, skipped }`)

## Philippine Holiday Presets

One-click loader for a chosen calendar year inserts missing nationwide Philippine holidays idempotently (`skipDuplicates: true`), preserving any custom names or types HR already entered for a date:
- **Fixed Regular**: Jan 1 (New Year's Day), Apr 9 (Araw ng Kagitingan), May 1 (Labor Day), Jun 12 (Independence Day), Nov 30 (Bonifacio Day), Dec 25 (Christmas Day), Dec 30 (Rizal Day).
- **Movable Regular**: Maundy Thursday (Easter − 3 days), Good Friday (Easter − 2 days), National Heroes Day (last Monday of August).
- **Standard Special Non-Working**: Black Saturday (Easter − 1 day), Aug 21 (Ninoy Aquino Day), Nov 1 (All Saints' Day), Nov 2 (All Souls' Day), Dec 8 (Feast of the Immaculate Conception), Dec 24 (Christmas Eve), Dec 31 (Last Day of the Year).

Movable Holy Week dates are computed via the anonymous Gregorian (Meeus/Jones/Butcher) Easter algorithm.

## Caching & Schema-Behind Resilience

- Office holidays are cached per office under tag `trchr-office-holidays` (60 s TTL, immediate invalidation via `revalidateTag(..., { expire: 0 })` on every mutation).
- Hot pages (Overview, Intern Home, History, DTR, Reviews) read holidays through `getCachedOfficeHolidays`, which fails open to `[]` if `isSchemaBehindError(err)` is true — keeping core attendance workflows alive if code deploys ahead of migration `0006_office_holidays`.
- The Setup → Holidays page (`listHolidays`) does **not** swallow `isSchemaBehindError`, so `loadUnlessSchemaBehind` renders `SchemaBehindNotice` cleanly, and write routes return `503 SCHEMA_BEHIND` via `errorResponse`.
- **Deployment gate**: apply `npm run prisma:deploy` to production and verify `/api/v1/health/ready` before merging into `main`.
