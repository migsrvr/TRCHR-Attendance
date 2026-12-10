# 3. Attendance: today's list, sessions, photos, warnings

[Back to the guide](README.md)

## What this is for

**Attendance** lists every session, grouped by office day, newest day first. A **session** is one Time in and its Time out. Use this page to:

- see who is in the office today;
- check one session: times, scans, photos, distance;
- find held sessions and refused scans;
- check a flagged scan and press **Mark checked**.

You cannot edit times here. Times change only through a correction from the intern ([Reviews](04-reviews.md)).

## Steps

### 1. Open the list

Press **Attendance** in the menu. The first group is **today** (it says "today · 21 scans").

![The Attendance records page](images/attendance-1-list.png)

*Attendance records. 1 searches by intern name, 2 filters by status, 3 is the date range. 4 opens a session.*

Each row shows:

| Column | Meaning |
| --- | --- |
| **Intern** | Name and department. Press the name to open the session |
| **Day · 08:00 to 20:00** | A bar for the day. Dark blue = counted time. Outlined = still open. Dashed red = held for review. Grey = the schedule |
| **Credited** | Hours counted for the day. `—` = still open. `held` = held for review |
| **Status** | What the session is (see the table below) |

The small text under a bar shows the times, for example `09:01–18:04`, and sometimes a link such as **correction open**.

### 2. Filter the list

- Type a name in **Search by intern**, then press Enter.
- Choose a **Department** or **Status**. The list updates by itself.
- Choose **From** and **To** dates, then press **Apply**.
- Press **Clear filters** to start again.

The **Status** choices are: Any status, **In office (no Time out)**, Complete, **Held or waiting on a request**, **Refused scan**.

![Filtered to held sessions](images/attendance-2-filter-held.png)

*Status set to "Held or waiting on a request" (1).*

### 3. Open a session

Press an intern's name. A **Session detail** card opens on the right.

![A session opened](images/attendance-3-session.png)

*The session detail for Ana Reyes on Oct 16 (1).*

The card has these parts:

- **Recorded hours**: the Time in and Time out that count. **Total time** is the clock time between them (labelled **before break & schedule** while uncredited). **Credited** is what counts after the policy (break, cap, rounding). See [How hours are counted](11-how-hours-are-counted.md).
- **Original scans** (HR only): each scan with its time, the checkpoint (for example "Main entrance · IN"), the **distance** from the office pin in metres (`14 m`), and the result.
- **Approved changes**: approved corrections, with before and after values in plain office times. "None yet" if nothing changed.
- Buttons at the bottom: **Intern profile**, and sometimes **Ask [name] for a correction** or a link to the correction.

Press the **X** at the top of the card to close it.

### 4. Look at photos and distance

Each original scan can show two small pictures: the intern's **selfie** and a photo of the **wall poster**. Next to them you see **Live photo checked** (hovering over it shows a short checksum that helps IT verify a photo if ever needed).

What to look for:

- The selfie shows the intern, in the office.
- The distance is below the office radius (the sample radius is 60 m). The correction page also draws a circle for it.
- The wall-poster photo shows the real office entrance.

*Sample data has no photos, so there is no picture of this part. With real scans you will see two small thumbnails next to the time, like this:*

```
09:01:38   Main entrance · IN · 14 m      Accepted
[selfie]  [wall poster]   Live photo checked
```

Photos are kept for a limited time (see [Privacy](13-privacy-and-access.md)). After that the card still shows the time and distance but no pictures. IT cannot see photos. Only HR can.

### 5. Read the warnings

Under a scan you may see small red tags. They do not stop the hours from counting. They tell you to look closer.

| Tag | Meaning |
| --- | --- |
| **Not on office Wi-Fi** | The scan came from an internet address that is not in the office Wi-Fi list ([Office and QR](08-setup-office-and-qr.md)) |
| **2 refused tries first** | The intern was refused one or more times before this scan passed |
| **Same phone used by [name] within 12 hours** | The same phone scanned for another intern within 12 hours |
| **Exact same GPS pin as before (possible fake GPS)** | The location was exactly the same as before, which real phones rarely do |

A scan can also be refused. It then shows **Refused scan** and a line such as "Reason: Outside office area". Refused scans do not count, but HR can see them.

![A refused scan](images/attendance-5-refused-scan.png)

*A refused scan: Carlo Bautista, 412 m from the office. No time is credited.*

### 6. Press "Mark checked" on a flagged scan

A scan with a warning shows in **Needs you** on Overview and adds to the **Reviews** count until you check it.

1. Open the session from **Overview** or **Attendance**.
2. Read the scan: time, distance, photos, tags. Ask the intern if you are unsure.
3. Press **Mark checked**.
4. You see **Marked checked.** The scan leaves Needs you. The hours were already counted, and stay counted.

*Sample data has no flagged scans, so here is a made-up example of one:*

```
08:44:10   Main entrance · IN · 22 m      Accepted
[Not on office Wi-Fi]  [2 refused tries first]
[ Mark checked ]
```

Only HR can press **Mark checked**. IT can see the warnings but not the button. A checked scan shows "Checked by [name], Oct 16" in place of the button.

### 7. Held sessions

A session is **held for review** when it cannot be counted yet. The usual reason is a **Time out after midnight**. A held session shows **Held for review**, `held` in Credited, and a box that says "Held for review." with the reason.

![A held session](images/attendance-4-held-session.png)

*Luis Ramos timed out at 00:40 the next day. The session is held and adds no hours. Press 1 to ask him for a correction.*

1. Press **Ask [first name] for a correction** (1). It shows only for a held session with no open request. The intern gets a notice with a link to request a correction for that day.
2. When they send it, it appears in [Reviews](04-reviews.md). Decide it there.

## What each status means

| Status | Meaning | Who acts |
| --- | --- | --- |
| **In office** | Time in, no Time out yet | Nobody. It counts once they scan out |
| **Complete** | Time in and Time out, hours counted | Nobody |
| **Held for review** | Held for review, no credit yet (for example, Time out after midnight) | HR |
| **Overdue (3+ days)** | A correction request waiting 3 workdays or more | HR |
| **Pending** | A correction request is waiting | HR |
| **Waiting on intern** | You asked a question; the intern must answer | Intern |
| **Refused scan** | The scan was refused (too far, location not precise, photo problem) | Intern scans again, or requests a correction |
| **Location uncertain** | The phone gave only a rough location | Intern scans again |
| **Cancelled** | The session was cancelled | Nobody |
| **No Time in yet** | Shown on the intern's own screen before the first scan | Intern |

## What you will see (sample)

```
Monday, Oct 19 · today · 21 scans
Ana Reyes      Marketing   08:57 -> now          -        In office
Jessa Lim      IT          08:30-12:02 13:01-14:32  4h 32m  Complete
Carlo Bautista Sales Ops   08:44 rejected · 412 m from office   0h 00m   Refused scan
Friday, Oct 16 · 46 scans
Luis Ramos     Sales Ops   16:10 -> 00:40 next day   held   Held for review
```

## Common problems

| Problem | What to do |
| --- | --- |
| An intern says they scanned but there is no row | Search their name. Look at **Refused scan**. They may have been refused. Check their [profile](05-interns.md) under **Refused scans**. |
| A session stays **In office** for days | They forgot to scan out. Ask them to send a correction. |
| The photo is missing | Photos are removed after the keep period. Old scans keep time and distance only. |
| "No sessions match these filters." | Press **Clear filters**. |
| Need a printable CSV of hours | Press **Open DTR reports** at the top right to build and download a [DTR report](06-reports-dtr.md). |
| An intern's hours look too low | Open the session and compare **Total time** with **Credited**. See [How hours are counted](11-how-hours-are-counted.md). |

## If something looks wrong, tell IT

- A session that is missing for an intern who clearly scanned, and no refused scan explains it.
- Photos that are missing for a scan from the last few days.
- A page error with a **Reference**.
