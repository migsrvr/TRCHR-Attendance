# 2. Overview: Needs you, hours progress, today

[Back to the guide](README.md)

## What this is for

**Overview** is the first page after you sign in. It answers three questions:

- Who is in the office right now?
- What is waiting for me?
- Who is behind on hours?

Open it first thing every morning.

## Steps

### 1. Read the four numbers at the top

![The Overview page](images/overview-1-page.png)

*The Overview page. 2 is Needs you, 3 is At the office today, 4 is Hours progress, 5 is the Reviews count in the menu.*

| Number | What it means |
| --- | --- |
| **In office now** | Interns with a Time in and no Time out today, out of all active interns |
| **Done for today** | Interns who scanned both IN and OUT today |
| **Missing Time out** | Open sessions missing Time out from earlier days |
| **Waiting on HR** | Things you must decide. It turns red when above 0, and shows how long the oldest has waited |

When today is an office holiday ([Policies and Holidays](09-setup-policies.md)), a quiet banner appears above the numbers: **"Today is a holiday · [Name] ([Type]) — interns are not expected in the office today."** If an intern still scans in on a holiday, they appear normally and their hours count.

### 2. Work through "Needs you"

The **Needs you** card lists what waits on an HR decision, **oldest first**. It shows the six oldest.

Each row says who, what, and how many days it has waited (4d = 4 days). The word on the right is its status:

| Word | Meaning |
| --- | --- |
| **Pending** | A correction request, waiting for you |
| **Overdue (3+ days)** | A correction waiting 3 workdays or more |
| **Held for review** | A session held for review, such as a Time out after midnight |
| **JEV** | Small tag. The advisory helper has a **Suggested category** ready for the request. It never decides |

The row types:

- **correction for [date]**: an intern asks to change a time. Open it and decide ([Reviews](04-reviews.md)).
- **missing day [date]**: the intern has no scans for that day and asked for a correction.
- **session on [date]**: a session held for review, for example a Time out after midnight ([Attendance](03-attendance.md)).
- **flagged scan on [date]**: an accepted scan HR should look at, for example from outside the office Wi-Fi. Open it and press **Mark checked**.

Press a row to open it. Press **Open reviews** (top right of the card) to see the whole queue.

If the card says **Nothing waiting on you.**, you are done.

### 3. Check "At the office today"

The **At the office today** card shows the latest scans first: name, department, status (**In office** since 08:57, **Complete**, or **Refused scan**) and the time. Press **View all 21 scans today** to open [Attendance](03-attendance.md).

### 4. Look at "Hours progress"

This table shows each intern's credited hours against the hours they need.

- **Behind pace** tab: the interns furthest behind first.
- **Finishing soon** tab: the nearest end dates first.

![Hours progress, Finishing soon tab](images/overview-3-finishing-soon.png)

*Press the Finishing soon tab (1) to switch.*

| Column | Meaning |
| --- | --- |
| **Credited** | Hours counted so far, for example `149h 10m / 486h` |
| **Remaining** | Hours still needed |
| **End date** | The internship end date |
| **Pace** | `On track`, or how many hours behind (for example `−41h`). Red means a full workday (8h) or more behind |

An intern with **no end date** has no pace (shown as a dash) and is not listed in these tabs.

Press an intern's name to open their [profile](05-interns.md).

### 5. Shortcuts

At the top right of Overview:

- **Generate DTR** opens [DTR reports](06-reports-dtr.md).
- **Add intern** opens the Add intern form ([Interns](05-interns.md)).

## What you will see (sample)

```
In office now 18 of 24 | Done for today 3 | Missing Time out 2 | Waiting on HR 4

NEEDS YOU
Ana Reyes · correction for Oct 15       Overdue (3+ days)   4d
  Missed Time out · proposes Time out 18:05
Paolo Cruz · correction for Oct 16      Pending             3d
Luis Ramos · session on Oct 16          Held for review     2d
  Time out after midnight · held for review, no credit yet
```

## Common problems

| Problem | What to do |
| --- | --- |
| The numbers look old | The page shows "updated 14:41" under the title. Reload the page. |
| "Waiting on HR" is higher than the rows in Needs you | Needs you lists only the six oldest. Open **Reviews** to see all. |
| A flagged scan is not in Needs you | It shows only after older items are cleared. Also, only the last 14 days count. |
| An intern is "In office" but went home | They forgot to scan out. It becomes a **Missing Time out**. Ask them to send a correction. |

## If something looks wrong, tell IT

- A page that says **Something went wrong**. Give IT the **Reference**.
- A number that does not match the [Attendance](03-attendance.md) list after a reload.
- "Office not configured" at the bottom of the menu.
