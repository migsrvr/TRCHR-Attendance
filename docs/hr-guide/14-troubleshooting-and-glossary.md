# 14. Troubleshooting and glossary

[Back to the guide](README.md)

## What this is for

Quick answers to day-to-day issues in the HR pages, plus a plain-English glossary of the words and badges you see on screen.

## Part 1. Common problems

### GPS and location issues

| What happened | Why | What to do |
| --- | --- | --- |
| Intern sees **"Your location isn't precise enough"** | Their phone reported a wide GPS margin of error (larger than **Max GPS margin of error** in [Office and QR](08-setup-office-and-qr.md)). Indoors near concrete or elevators often causes this. | Ask them to turn on Precise Location in phone settings, step closer to the entrance or a window, and scan again. |
| Intern sees **"You're outside the office area"** | Their reported location plus margin of error sat outside the **Accept radius**. | Check their distance on their [profile](05-interns.md) under **Refused scans**. If honest scans at the real entrance keep failing, check the office pin and radius in [Office and QR](08-setup-office-and-qr.md). |
| Intern sees **"Location looked faked"** or HR sees **"Exact same GPS pin as before (possible fake GPS)"** | The phone sent an unrealistically exact or repeated GPS reading. | Check the selfie and wall-poster photo in [Attendance](03-attendance.md), speak with the intern, then press **Mark checked** once reviewed. |

### Office Wi-Fi flag ("Not on office Wi-Fi")

| What happened | Why | What to do |
| --- | --- | --- |
| A scan shows a red **Not on office Wi-Fi** tag | The scan came from an IP address not listed under **Office Wi-Fi IP addresses**. The hours still count, and the scan appears in **Needs you**. | Most often the intern was on mobile data. Check the selfie, wall-poster photo, and distance in [Attendance](03-attendance.md), then press **Mark checked**. |
| Almost everyone is flagged **Not on office Wi-Fi** today | The office internet provider changed the public IP address, or the office has a second internet line. | From an office computer on the office Wi-Fi, open [Office and QR](08-setup-office-and-qr.md), press **Add this network**, and press **Save location**. |

### Refused scans

| What happened | Why | What to do |
| --- | --- | --- |
| Intern says they scanned, but nothing is in **Attendance** | A refused scan does not create a session. It is listed under **Refused scan** in [Attendance](03-attendance.md) and under **Refused scans** on the intern's [profile](05-interns.md). | Filter Attendance by **Refused scan** or open the intern's profile to see the exact reason, distance, and margin of error. If they were genuinely at the office and could not scan, ask them to submit a correction request. |
| Intern sees **"This code is no longer valid"** | The QR poster expired or was rotated. | Print and post the latest poster from [Office and QR](08-setup-office-and-qr.md) and throw away the old paper. |

### Missing Time out and Held for review

| What happened | Why | What to do |
| --- | --- | --- |
| Overview shows a **Missing Time out** | An intern scanned Time in on an earlier day and never scanned Time out. The day adds 0 hours until fixed, and the intern cannot scan Time in on a new day until resolved. | Remind the intern to send a correction request for that day with the real Time out ([Reviews](04-reviews.md)). |
| A session says **Held for review** (`held`) | The intern scanned Time out after midnight (on the next office day). Overnight scans never credit automatically. | Open the session in [Attendance](03-attendance.md), press **Ask [name] for a correction**, and decide the request in [Reviews](04-reviews.md). |

### Scheduled policies

| What happened | Why | What to do |
| --- | --- | --- |
| A published policy says **Scheduled** instead of **Active** | Published policies can only start tomorrow or later. It turns **Active** automatically at midnight on its start date. | Wait until its start date. No action needed. |
| Hours on past days did not change after publishing a new policy | That is on purpose. Each office day keeps the policy version that was in effect on that day. | If you need a different rule going forward, make a new draft from the latest version ([Policies and Holidays](09-setup-policies.md)). |

### Holidays on History and DTR

| What happened | Why | What to do |
| --- | --- | --- |
| A holiday shows as a grey **Holiday** row with `—` in Credited | Unworked holidays are excluded from workdays and pace, earn zero auto-credit, and have no correction button on the intern's phone. | Normal behavior. |
| An intern worked on a holiday and got credited hours | Working on a holiday still counts using the active policy, and the DTR notes `Holiday: [Name]`. | Normal behavior. |
| A typhoon closure or local holiday was announced late | Add it on [Holidays](09-setup-policies.md) even after the date has passed. | Workday counts, pace, Intern History, and DTR reports update right away. Any hours already worked on that date stay credited. |

### Page errors and "Tell IT" notices

![A page not found screen](images/troubleshooting-1-not-found.png)

*A Page not found screen. Use the button to go back to Overview.*

| What you see | What it means | What to do |
| --- | --- | --- |
| **"Page not found"** | The link is old, mistyped, or points to a deleted intern. | Go back to Overview and navigate from the menu. |
| **"Something went wrong"** with **Reference** (8 characters) | A server or database problem. | Press **Try again**. If it repeats, send IT the page name, what you pressed, and the 8-character **Reference**. |
| **"The database needs an update. Tell IT."** | A recent app update needs a database step from IT. | Tell IT. Other pages keep working in the meantime. |
| **"QR signing keys are not set up. Tell IT."** | IT needs to configure the QR keys before new posters can be printed or rotated. | Tell IT. Existing posters are not affected. |
| Setup or reset emails fail for everyone | Mail delivery settings need attention. | Tell IT. Accounts are still created; use **Resend** once mail works again. |

---

## Part 2. Glossary

| Term | Plain meaning |
| --- | --- |
| **Time in** | The intern's arrival at the office, recorded by scanning the **IN** poster or through an approved correction. |
| **Time out** | The intern's departure from the office, closing an open attendance record for the day. |
| **Recorded hours** | The Time in and Time out currently on file for a session (shown in the Attendance detail panel), including any approved corrections. |
| **Total time** | Plain clock time between Time in and Time out **before break & schedule** deductions are applied. |
| **Credited hours** | The time that counts toward the intern's required hours after applying the schedule window, break, daily cap, and rounding ([How hours are counted](11-how-hours-are-counted.md)). |
| **Overdue (3+ days)** | A pending correction request that has waited 3 or more workdays for an HR decision. |
| **Held for review** | An attendance session that cannot be credited automatically (for example, a Time out after midnight) and waits for a correction and HR decision. |
| **Refused scan** | A scan attempt that failed validation (outside the office area, poor GPS margin of error, expired poster, or photo issue). Kept for HR to see; adds no hours. |
| **Cancelled** | A session or internship that was voided or cancelled and does not count. |
| **Replaced** | A correction request replaced by a newer request for the same day, or an older policy version replaced by a newer active version. |
| **Suggested category** | An advisory label and **% match** produced by the helper (Jev) from the intern's correction text, along with **Details completeness**. Never decides; HR always decides. |
| **Trimmed to schedule** | DTR note meaning time scanned before the schedule start or after the schedule end was left out of credited hours. |
| **Regular holiday** | A nationwide Philippine regular holiday observed by the office (e.g., New Year's Day, Independence Day, Christmas Day). |
| **Special non-working day** | A nationwide Philippine special non-working holiday observed by the office (e.g., Ninoy Aquino Day, All Saints' Day, Christmas Eve). |
| **Office closure** | An ad-hoc non-working day declared for the office (e.g., typhoon suspension, building maintenance, year-end break). |
| **Reference** | A short tracking code shown on error screens (8 characters) and in Audit log details. Give it to IT when reporting a problem so they can find the exact log entry. |
| **DTR** | Daily Time Record — a date-range summary of an intern's or department's daily times, holidays, and credited hours, viewable on screen and downloadable as CSV. |
| **Partly pending** | A DTR day with two or more sessions where at least one session is finished (counted) and another is still open or held for review (not counted yet). |
| **Checkpoint** | A printed office QR poster tied to a location and action (**Time in** or **Time out**), rotated monthly. |
