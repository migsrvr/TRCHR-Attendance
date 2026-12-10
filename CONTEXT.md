# TRCHR Domain Glossary

Canonical business terms used across Top Realty's Intern Attendance System.

- **Time in**: An intern's recorded arrival at the office, created by scanning the office Time-in QR poster (with selfie and location) or through an approved correction.
- **Time out**: An intern's recorded departure from the office, closing an open attendance record for the day.
- **Attendance**: The record of an intern's presence on a given office date, consisting of one or more paired Time-in and Time-out entries (or an open entry while still in the office).
- **Workday**: A calendar date when interns are expected to report according to the office's active policy schedule, excluding weekends (non-scheduled days) and configured office holidays.
- **Holiday**: A specific full-day calendar date configured for an office on which interns are not required to report. Unworked holidays do not count as missed workdays and earn zero auto-credit; if an intern works on a holiday, actual rendered hours are credited normally.
- **Regular holiday**: A nationwide Philippine regular holiday (e.g., New Year's Day, Independence Day, Good Friday, Christmas Day) observed by the office.
- **Special non-working day**: A nationwide Philippine special non-working holiday (e.g., Ninoy Aquino Day, All Saints' Day, Christmas Eve) observed by the office.
- **Office closure**: An ad-hoc non-working day declared for a specific office (e.g., typhoon suspension, building maintenance, company break).
- **Credited hours**: Approved working time counted toward an intern's required internship hours after applying the active policy's schedule window, break deductions, rounding, and daily cap.
- **Correction**: A request submitted by an intern asking HR to add a missed Time in or Time out, or to adjust an existing attendance record, with a reason.
- **Refused scan**: A QR scan attempt that did not pass validation (for example, outside the office area, poor GPS margin of error, expired poster, or wrong action). Refused attempts are kept for HR visibility and do not create attendance.
- **Overdue (3+ days)**: A pending correction request that has waited three or more workdays without a decision from HR.
- **Held for review**: An attendance record that was not closed before the end of the office day (or flagged overnight) and waits for a correction before hours can be credited.
- **DTR (Daily Time Record)**: A date-range attendance summary for an intern or department showing daily Time in, Time out, credited hours, holidays, and workdays, viewable on screen or exported as CSV.
- **Office**: A physical Top Realty workplace with a name, location pin, accept radius, max GPS margin of error, optional Office Wi-Fi addresses, time zone, QR posters, policies, and holiday calendar.
- **Policy**: A versioned set of office attendance rules defining scheduled workdays, work hours window, break rules, rounding, and daily hour cap, taking effect from a scheduled office date.
- **Department**: An organizational team within Top Realty (e.g., Marketing, Leasing, IT) to which an intern's internship is assigned.
- **Roles**:
  - **Intern**: Scans office QR posters for Time in and Time out, views own hours and history, and submits or replies to correction requests.
  - **HR**: Manages office setup (location, QR posters, policies, departments, holidays), reviews and decides corrections, inspects flagged scans and photos, edits internships, and manages intern/staff accounts.
  - **IT**: Oversight and account administration role; reads all HR pages, reports, exports, and the audit log, and manages intern, HR, and IT accounts, but cannot review corrections, change office setup, edit internships, or view scan photos.
