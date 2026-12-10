# 5. Interns: add, edit, links, disable, delete, profile

[Back to the guide](README.md)

## What this is for

**Interns** is the directory of all intern accounts. Use it to add a new intern, send links, fix a name or email, change an internship, switch an account off, delete an account, and look at one intern's hours.

HR can do everything here. IT can do the account jobs (add, links, sign out, disable, delete) but **cannot edit an internship** (the **Edit internship** button is hidden for IT).

## A. Find an intern

1. Press **Interns**.
2. Use the tabs: **All**, **Active**, **Setup pending**, **Finished**, **Disabled**. The numbers are counts.
3. Type a name or email in **Search name or email**, then press Enter. Use **All departments** to pick one department.

![The intern directory](images/interns-1-directory.png)

*The directory. 1 adds an intern, 2 are the tabs, 3 searches, 4 picks a department.*

Each row shows name and email, department, **Hours credited** (for example `312h 30m / 486h`), the internship dates, and the **Account** status:

| Status | Meaning |
| --- | --- |
| **Active** | Can sign in and scan |
| **Setup pending** | Added, but has not chosen a password yet |
| **Finished** | The internship is over. History stays |
| **Disabled** | Switched off. Cannot sign in. Records are kept |

Press the three dots on a row for **View profile** and **Generate DTR**. For a pending intern the dots offer **Fix name or email** and **View setup history** instead.

![The row menu](images/interns-7-row-menu.png)

*The three-dot menu (1).*

## B. Add an intern (and send the setup link)

1. Press **Add intern** (top right of Interns, or on Overview).
2. Fill in the form.

![The Add intern form](images/interns-2-add-empty.png)

*The form. 1 name, 2 email, 3 department, 4 required hours, 5 start date, 6 end date (optional).*

| Field | What to type |
| --- | --- |
| **Full name** (1) | Their real full name, for example `Rina Mendoza` |
| **Email** (2) | The address they will sign in with. Check it twice: the link goes there |
| **Department** (3) | Choose from the list. Add departments in [Departments](10-setup-departments-and-team.md) |
| **Required hours** (4) | Whole hours, 1 to 2000. It starts at 486. Change it if their school needs a different number |
| **Start date** (5) | The first day. Scanning opens on this date |
| **End date** (6) | Optional. You can leave it empty |

3. Press **Create and send link**.

![The form filled in](images/interns-3-add-filled.png)

*Filled in. Press Create and send link (1).*

4. You see a green message: "Sam Villanueva was added. A setup link is on its way to ..." Press **Done**, or **Add another**.

![The intern was added](images/interns-4-added.png)

*The result (1). The intern shows as Setup pending until they choose a password.*

The email has a **setup link**. It works once and expires in 3 days. Passwords are never sent by email.

If the message says **"The setup email couldn't be sent"**, the intern was still added. Use **Resend** in the directory later, and tell IT about the email problem.

![Form errors](images/interns-5-add-errors.png)

*Empty fields show red messages (1), for example "Enter the intern's full name."*

## C. Resend a setup link

1. Open the **Setup pending** tab.
2. Find the intern. The line under their status says "Link sent Oct 18" or "Link not sent".
3. Press **Resend**.
4. You see **New link sent**. The old link stops working.

![Setup pending tab](images/interns-6-pending.png)

*Press Resend (1).*

If it says **Try again**, the email did not go out. The old link still works. Try again later, then tell IT.

## D. Open an intern's profile

Press the intern's name.

![An intern profile](images/interns-8-profile.png)

*The profile. 1 is Hours, 2 is the Internship card with the account buttons, 3 is the records.*

- **Hours** (1): credited against required, remaining, and the end date. If requests are open it says "1 pending correction could add 8h 01m once decided."
- Four numbers: **Days attended**, **Average per day**, **Corrections** (approved, rejected, open) and **Refused scans**.
- **Refused scans**: the last 10 refused scans with the date, the reason, the distance and the accuracy.
- **Internship** (2): department, office, required hours, policy, and the account buttons.
- **Records** (3): three tabs: **Attendance** (last 7 days), **Corrections**, **Assignment history**.
- **Generate DTR** (top right) opens [DTR reports](06-reports-dtr.md) for this intern.

![Refused scans on the profile](images/interns-13-refused-scans.png)

*Refused scans (1). Here, one scan was refused because the location was not precise enough (48 m away, accuracy ±31 m).*

The reasons you may see: **Outside office area**, **Location not precise enough**, **Location looked faked**, **Old location**, **Photo problem**, **Refused**.

![The Corrections tab on a profile](images/interns-14-profile-corrections.png)

*The Corrections tab (1) lists this intern's requests. Press one to open it.*

## E. Edit name, email or the internship

1. On the profile, press **Edit internship** (1).

![Account buttons](images/interns-9-account.png)

*1 Edit internship, 2 Sign out all devices, 3 Send password reset link, 4 Disable account, 5 Delete intern.*

2. Change what you need.

![The Edit internship form](images/interns-10-edit.png)

*1 name, 2 email, 3 required hours, 4 end date, 5 internship status.*

| Field | Notes |
| --- | --- |
| **Full name** | Fix a spelling. Only changed fields are checked |
| **Email** | If you change it, the intern is **signed out**. If they never set a password, send a new setup link |
| **Department** | A list appears when departments exist. A move keeps earlier days under the old department in reports |
| **Required hours** | Whole hours |
| **End date** | Optional. Cannot be before the start date |
| **Internship status** | **Active**, **Finished** or **Cancelled** |

You **cannot change the start date** here.

3. Press **Save changes**. You see "Internship updated. Audit history has been recorded." Press **Done**.

If the page says the attendance changed while you were editing, reload and try again.

## F. Send a password reset link, sign out, disable

All on the profile, under **Account** (see the picture above).

| Button | What it does | What you see |
| --- | --- | --- |
| **Sign out all devices** | Signs them out everywhere | "Signed out everywhere. They'll need their password to scan again." |
| **Send password reset link** | Emails a link (works once, expires in 3 days). For a pending intern the button says **Resend setup link** | "Link emailed. It works once and expires in 3 days." |
| **Disable account** | Opens a confirm box. Press **Disable account** again. They are signed out and cannot scan. History is kept | "Account disabled." |
| **Enable account** | Replaces Disable for a disabled account | "Account turned back on." |

![Disable account confirm box](images/interns-11-disable.png)

*Confirm (1). You can turn the account back on at any time.*

**Disable, do not delete,** when an intern leaves. Disabling keeps all records.

## G. Delete an intern (cannot be undone)

Delete is for a mistake, for example an account made for the wrong person. It removes the account, sign-ins, setup links, internships, scans, **selfies**, sessions, corrections and notes. Their hours leave every DTR report. The audit log keeps one line that says the intern was deleted (name and counts, no email).

1. On the profile, press **Delete intern** (5 in the account picture).
2. Read the box. Type the intern's **full name** in the field (1). Capital letters and extra spaces do not matter.
3. The red **Delete intern** button (2) turns on. Press it.
4. You return to the directory: "Intern deleted. Their account and records are gone, and they no longer appear in DTR reports."

![Delete confirm box](images/interns-12-delete.png)

*Type the name (1), then press Delete intern (2).*

## Sample

| Name | Email | Department | Hours | Dates |
| --- | --- | --- | --- | --- |
| Sam Villanueva | sam.villanueva@example.com | Marketing | 486 | Dec 14, 2026 to Apr 30, 2027 |

(Made up. Use real details in the real app.)

## Common problems

| Message or problem | What to do |
| --- | --- |
| "Enter a valid email address." | Check for a missing `@` or a space. |
| "Choose a department." | Pick one. If the list is empty, add one in [Departments](10-setup-departments-and-team.md). |
| "Enter whole hours between 1 and 2000." | Use a whole number, with no decimals. |
| "End date must be on or after the start date." | Fix the dates. |
| "That email already has an account." | Each person needs their own address. Search for the person first. |
| The intern never got the email | Check the address and their spam folder. Press **Resend**. Tell IT if it keeps failing. |
| "Try deleting again" | The intern was scanning at that moment. Wait a few seconds and press Delete again. Nothing was removed. |
| An intern shows "Finished" too early | Open **Edit internship** and check **End date** and **Internship status**. |
| The intern has no end date and no pace | That is normal. Pace needs an end date. |

## If something looks wrong, tell IT

- Setup emails fail for everyone.
- A reset link works for nobody.
- "Page not found" for an intern you can see in the list.
- You deleted the wrong person. Delete cannot be undone from the app. Tell IT at once.
