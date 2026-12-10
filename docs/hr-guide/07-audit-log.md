# 7. Audit log

[Back to the guide](README.md)

## What this is for

The **Audit log** is the record of who changed what, and when. Nobody can edit or delete an entry. Use it to answer questions such as:

- Who approved this correction?
- Who disabled this account?
- When did the office radius change?
- Was a setup link sent, and when?

HR and IT can both read it and export it.

## What it records

| It records | Examples |
| --- | --- |
| Corrections | A request was sent, approved, rejected, or sent back with a question. A comment was added. A reading was retried |
| Attendance | A session was held for review. A scan was marked checked. An HR person asked for a correction. A DTR was downloaded |
| Accounts and interns | An intern was added, edited, disabled, enabled, deleted. A setup or reset link was sent. Someone was signed out everywhere. A password was set. HR and IT people were invited or switched off |
| Office settings | The radius, GPS margin of error, pin or Wi-Fi list changed. The audit entry says **whether** the pin moved, but never the coordinates |
| QR codes | A checkpoint was added, rotated, rotated all, or revoked |
| Policies | A draft was created or saved. A version was published |
| Holidays | A holiday was added, updated, deleted, or loaded from Philippine presets |

It does **not** copy original scans, location coordinates or the text of correction requests. Open the linked record to see them.

When an intern is **deleted**, the log keeps one line (name and counts, no email). Rows the intern wrote themselves then show "Deleted intern" instead of "System".

## Steps

### 1. Open the log

Press **Audit log** in the menu (under **Setup**).

![The audit log](images/audit-1-page.png)

*The audit log. 1 searches, 2 filters by who, 3 filters by action, 4 downloads a CSV.*

Each row has five columns:

| Column | Meaning |
| --- | --- |
| **When** | Date and time in the office time zone |
| **Who** | The HR or IT person. IT people show "(IT)" after their name. *System* means the app did it by itself, for example holding a session after midnight |
| **Action** | Plain description of what was done (for example `Changed office settings`, `Approved correction`, `Added holiday`) |
| **Record** | Plain label for what was changed (for example `Office`, `Correction`, `Policy`, `Holiday`). Blue names are links: press one to open the record |
| **Change** | A short summary, for example "Accept radius 50 m → 60 m · settings v3". A blue summary with an arrow opens a **Before / After** table and the **Reference** code |

### 2. Find an entry

- Type a name or record in **Search intern or record** and press Enter.
- **Who**: **Anyone**, **HR and IT**, or **System**.
- **Action**: **All actions**, **Corrections**, **Attendance**, **Accounts and interns**, **Office settings**, **QR codes**, or **Policies**.
- Press **Clear filters** to start again.

![Filtered to policies](images/audit-2-filtered.png)

*Filtered to Policies (1).*

The footer says "Showing 100 of 340 entries". The screen shows the **newest 100**. To see older ones, narrow with the filters, or download the CSV.

### 3. Open the before and after

A row with a blue summary and a small arrow (for example "Session revised") expands. Press it. You see each field with its **Before** and **After** value (with the new value highlighted), plus the **Reference** code underneath. Give that **Reference** to IT if you ever need them to trace an entry.

### 4. Download the CSV

Press **Export CSV** (4). The file uses the same filters as the screen: search, who, and action. It holds every matching entry, not just the newest 100.

If there are more than **10,000 rows**, the export stops with "The export is over 10000 rows. Narrow the dates and try again." Use the filters, then try again.

## What you will see (sample)

```
Oct 19 · 09:10  [HR NAME]  Changed office settings   Top Realty office            Accept radius 50 m -> 60 m · settings v3
Oct 18 · 16:40  [HR NAME]  Created intern            Rina Mendoza                 Leasing · 486h · starts Oct 26
Oct 17 · 00:41  System     Held session for review   Luis Ramos · Oct 16          Time out landed after midnight
Oct 14 · 11:32  [HR NAME]  Approved correction       Ana Reyes · Oct 13           Session revised v
```

## Common actions you will see

| Action | Plain meaning |
| --- | --- |
| **Added intern** / **Updated intern details** | An intern was added, or their name or email was fixed |
| **Resent setup link** / **Resent staff setup link** | A setup link was sent again |
| **Sent password reset link** / **Password changed** | A reset link was sent, or a password was set from one |
| **Signed out all devices** / **Signed out staff user** | Someone was signed out everywhere |
| **Disabled account** / **Re-enabled account** / **Changed staff account status** | An account was switched off or on |
| **Invited staff user** | An HR or IT person was invited |
| **Deleted intern** | An intern and their records were deleted |
| **Updated internship** | Hours, end date, department or status changed |
| **Asked for correction** | HR asked an intern to file a correction |
| **Held overnight attendance** | A session was held (Time out after midnight) |
| **Marked flagged scan checked** | HR pressed **Mark checked** on a flagged scan |
| **Submitted correction** / **Replaced correction** / **Added correction comment** | An intern sent, replaced or commented on a request |
| **Approved correction** / **Rejected correction** / **Asked for more info** | HR decided or asked a question on a request |
| **Retried suggested reading** | HR asked for a new suggested category reading |
| **Changed office settings** | Office location settings or the Office Wi-Fi list changed |
| **Added QR checkpoint** / **Rotated QR code** / **Rotated all QR codes** / **Revoked QR checkpoint** | QR poster changes |
| **Created policy draft** / **Saved policy draft** / **Published policy** | Policy changes |
| **Added holiday** / **Updated holiday** / **Deleted holiday** / **Loaded PH holidays** | Office holiday calendar changes |
| **Added department** / **Renamed department** / **Deactivated department** / **Reactivated department** | Department changes |
| **Exported DTR CSV** | A DTR CSV was downloaded |

## Common problems

| Problem | What to do |
| --- | --- |
| "No entries match these filters." | Press **Clear filters**. |
| I cannot find an old entry | The page shows the newest 100. Search by the person's name, or pick an action. |
| A name in **Record** is not a link | The record no longer exists (for example a deleted intern). |
| "The export is over 10000 rows." | Add filters, then export again. |
| The **Who** column says *System* | The app did it, not a person. |

## If something looks wrong, tell IT

- An action you did is missing from the log.
- An entry names someone who did not do it. Tell IT at once: it may mean someone else used their account.
- The export fails.
