# 13. Privacy and who can see what

[Back to the guide](README.md)

## What this is for

This page explains who can see and change what in Top Realty Attendance, what data the app keeps from each scan, how long photos stay, and how to handle exported CSV files safely.

Interns see a plain-English privacy notice at `/privacy` and must accept it the first time they set their password. The app records the notice version they accepted in the [Audit log](07-audit-log.md).

## Who can see and do what

The app has three roles: **Intern**, **HR**, and **IT**.

| Area | Intern | HR | IT |
| --- | --- | --- | --- |
| Own attendance, hours, corrections | Yes | — | — |
| All interns' attendance and scans | No | Yes | Read only |
| Scan photos (selfies and wall-poster photos) | No | **Yes** | **No** |
| Decide correction requests | No | **Yes** | Read only |
| Mark flagged scans checked | No | **Yes** | Read only |
| Ask an intern for a correction | No | **Yes** | No |
| Add interns, resend/reset links, sign out, disable, delete | No | Yes | Yes |
| Edit internship details (department, hours, end date, status) | No | **Yes** | **No** |
| Office location, Wi-Fi list, QR posters, policies, holidays, departments | No | **Yes** | Read only |
| DTR reports and Audit log (view and export CSV) | No | Yes | Yes |
| Manage HR accounts | No | Yes | Yes |
| Manage IT accounts | No | Only invite the first IT account, while no IT account is active or waiting for setup | **Yes** |

**Key rules to remember:**

- **Only HR can see scan photos.** IT sees the scan time, distance, accuracy, and any warning tags, but never sees selfies or wall-poster photos.
- **Only IT manages IT accounts.** HR cannot disable or edit IT accounts, so HR cannot switch off the people who review the audit trail.
- **HR cannot edit attendance directly.** Times change only when an intern submits a correction request and HR approves it. Original scans are never overwritten.
- **Nobody can see passwords.** Passwords are stored only as one-way hashes. If someone forgets theirs, send a password reset link ([Sign in](01-sign-in.md)).

## What the app collects

| When | What is recorded | Why |
| --- | --- | --- |
| Account setup | Name, email, department, required hours, internship dates, hashed password | Identify the intern and calculate required hours |
| Every scan (accepted or refused) | Selfie, wall-poster photo (when the camera can take one), GPS location, GPS margin of error, time | Confirm the intern was at the office entrance when scanning |
| Every scan | A browser device identifier (kept in a cookie) and IP address | Notice shared phones within 12 hours and scans outside the office Wi-Fi |
| Sign in | IP address and browser type of the session | Keep sessions secure |
| Correction requests | Proposed times, reason, explanation, comments, HR decision note | Review and document attendance changes |

The phone's camera and location are used **only while the intern is scanning**. The app never tracks interns in the background.

## How long data is kept

- **Scan photos (selfies and wall-poster photos):** deleted automatically after the retention period (**60 days** in production; 90 days if unset). After photos are removed, the scan's time, distance, accuracy, and photo checksum stay so attendance records remain complete.
- **Database backups:** private backup copies (which include photos from when the backup was made) are kept for about 4 more weeks before rotating out.
- **Attendance, corrections, and audit history:** kept as the record of the internship hours.
- **Deleting an intern:** using **Delete intern** on a profile removes the account, internships, scans, selfies, sessions, and corrections permanently. The audit log keeps one line (`Deleted intern`) with the name and counts, and strips the intern's email from audit entries. Only delete an account made by mistake; use **Disable account** when an intern finishes or leaves ([Interns](05-interns.md)).

## What goes to the advisory helper (Jev)

When an intern sends a correction request or replies to a question, the text of the request may be sent to an outside AI service (TypeSafe Jev) to produce a **Suggested category** and **Details completeness** score.

- It is **advisory only**. It never approves, rejects, or changes hours.
- Scan photos are never sent to it.
- A person in HR always makes the decision.

## Audit trail accountability

Every staff action — approving or rejecting a correction, changing the office radius or Wi-Fi list, publishing a policy, adding a holiday, exporting a DTR, or disabling an account — is recorded in the [Audit log](07-audit-log.md) with who did it and when.

- Nobody can edit or delete audit entries.
- HR and IT accounts are never deleted (only disabled), so past approvals and changes always stay tied to the person who made them.
- Office coordinates (latitude and longitude) are never written into the audit log; the log only notes that the office pin moved.

## Handling exported CSV files safely

When you press **Export CSV** on [DTR reports](06-reports-dtr.md) or the [Audit log](07-audit-log.md), the file saves to your computer's Downloads folder.

1. Move the CSV into Top Realty's authorized HR folder and delete the copy from Downloads.
2. Never send DTR or audit CSV files to personal email accounts, public chats, or people outside HR, IT, or the intern's school coordinator (when authorized).
3. On a shared office computer, always **Sign out** (arrow icon at the top right) and clear downloaded CSVs when you finish.
4. Keep printed QR posters inside the office entrance — never post pictures of them online or in group chats. If a poster photo leaks, press **Rotate code** or **Rotate all** right away ([Office and QR](08-setup-office-and-qr.md)).

## If something looks wrong, tell IT

- An intern asks to review or correct personal data held about them and you need help checking what is stored.
- Scan photos older than the keep period are still appearing.
- You see an audit log entry under your name that you did not make — tell IT immediately and sign out all devices.
