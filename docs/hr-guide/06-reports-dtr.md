# 6. DTR reports: periods, CSV download, "Partly pending"

[Back to the guide](README.md)

## What this is for

A **DTR** (daily time record) lists an intern's days, times and credited hours for a period. You can also make one for a whole department. Check it on screen, then download it as a CSV file that opens in Excel.

The numbers use the same calculation as every other page ([How hours are counted](11-how-hours-are-counted.md)).

HR and IT can both open and download DTR reports.

## Steps

### 1. Open the page

Press **DTR reports** in the menu. Or press **Generate DTR** on Overview, in a row of the intern directory, or on an intern's profile (the intern is then already chosen).

![The DTR page](images/reports-1-page.png)

*The DTR page. 1 chooses who, 2 chooses the period, 3 updates the preview, 4 downloads the CSV.*

Under **Report options**, pick who, the period, and what to include.

### 2. Choose who

In **Intern or department** (1), pick one intern, or a whole department.

### 3. Choose the period

Under **Period** (2), pick one:

| Choice | Covers |
| --- | --- |
| **This month so far** | The 1st of this month up to today. This is what opens first |
| **Whole month** | The whole of this month, including days that have not happened yet |
| **Last month** | The whole of last month |
| **Custom** | Any dates you pick in **From** and **To**. Maximum 62 days |

Each choice shows its dates under its name. Today's date is the office date (Asia/Manila), not your computer's date. If you change a date yourself, the choice switches to **Custom**.

![A custom period](images/reports-3-custom.png)

*Custom: pick From and To (1).*

### 4. Choose what to include

Under **Include**, tick or untick:

| Option | Effect |
| --- | --- |
| **Show each Time in/out pair separately** | A day with two sessions shows both. Unticked: first Time in to last Time out |
| **Pending and held items** | Shows days with open requests or held sessions, marked as pending |
| **Include total time before deductions** | Adds a column with the plain total time before break and schedule deductions |

### 5. Check the preview

Press **Update preview** (3). Read the four numbers above the table.

![A month for one intern](images/reports-2-table.png)

*A DTR for one intern (1): the numbers on top and one row per day.*

| Number | Meaning |
| --- | --- |
| **Credited this period** | Hours counted in this period |
| **Days credited** | Days with credited time, "of N workdays". It says "so far" while the period is not over |
| **Pending items** | Days with something still open |
| **Remaining overall** | Hours the intern still needs for the whole internship |

In the table, each day shows **Sessions**, **Credited**, and **Notes**. A regular workday with no scans says **No attendance**. An office holiday with no scans shows as a muted **Holiday** row with `—` in **Credited** and the holiday name and type in **Notes**. The last row is **Total credited**.

Days before the intern's start date, days after their end date or after today, and configured office holidays are **not** counted as missed workdays.

## How holidays appear on a DTR

Office holidays configured in [Policies and Holidays](09-setup-policies.md) appear clearly in both the preview and the CSV:

- **Unworked holiday:** appears as a muted **Holiday** row (`—` in Credited) with the holiday name and type (for example `Ninoy Aquino Day · Special non-working day`), and is **excluded** from the workday count ("of N workdays"). In the CSV, Status is `Holiday`.
- **Worked holiday:** if an intern scans in and out on a holiday, their hours are **credited normally** using the active policy, and **Notes** carries `Holiday: [Name]`.

![A DTR preview showing office holidays](images/reports-6-holidays.png)

*A custom period showing Ninoy Aquino Day (1) and National Heroes Day (2) as muted Holiday rows.*

For a department, the table lists each intern with **Days credited**, **Credited** and **Pending**, and a total.

![A department report](images/reports-4-department.png)

*A department (1): one row per intern.*

### 6. Download the CSV

Press **Export CSV** (4). A file such as `dtr-ana-reyes-2026-10-01-to-2026-10-19.csv` is saved. Open it in Excel.

The CSV matches the preview. Its columns are: **Date, Day, Time in, Time out, Credited, Credited minutes, Status, Notes**, plus **Raw elapsed** if you ticked it. The last line is **Total credited**.

The **PDF layout** button is grey. It is not ready: it waits for HR's DTR template. Use the CSV.

## What "Partly pending" means

A day is **Partly pending** when it has **two or more sessions**, and at least one is finished but another is **still open or held for review**.

- The finished session **counts**.
- The open or held session adds **nothing yet**.
- The row is marked so you know the day may grow.

Example: Marco timed in at 08:52 and out at 12:00, then timed in again at 13:01 and has not scanned out. The morning counts. The afternoon does not, until he scans out or a correction is approved.

If you export now, the day shows **Partly pending**. If the DTR is final, decide the open request first ([Reviews](04-reviews.md)), then press **Update preview** again.

A day with only an open or held session (nothing finished) shows **Pending, not in total** or **Open, not in total**.

## What you will see (sample)

```
Ana Reyes · Oct 1–31, 2026         Marketing · policy v2 · Asia/Manila
Credited this period 76h 40m | Days credited 10 of 13 workdays so far | Pending items 1 | Remaining overall 173h 30m

Date        Sessions                 Credited   Notes
Thu Oct 1   09:02-18:01              7h 58m
Fri Oct 2   08:55-18:05              8h 00m     Trimmed to schedule
Tue Oct 6   08:58-12:01 / 13:00-17:30   7h 30m
Fri Oct 9   No attendance            0h 00m
Tue Oct 13  09:10-17:45              7h 35m     Approved correction
Thu Oct 15  09:04 -> no Time out     0h 00m     Overdue (3+ days)
Mon Oct 19  08:57 -> in progress     -          In progress, not counted yet
Total credited                       76h 40m    Pending rows add nothing until decided
```

Notes you may see in the last column:

| Note | Meaning |
| --- | --- |
| **Trimmed to schedule** | Time outside the policy hours was left out (for example 08:55 to 09:00) |
| **Daily cap applied** | The day hit the daily cap |
| **Approved correction** | An approved correction changed this day |
| **Holiday** / **Holiday: [Name]** | A configured office holiday (unworked holidays earn no auto-credit; worked holidays credit normally) |
| **Overdue (3+ days)** / **Pending** | A request or held session is still open |

## Common problems

| Message or problem | What to do |
| --- | --- |
| "The end date is before the start date. Pick a To date on or after From." | Fix the dates. |
| "Choose both dates." | Fill in both From and To. |
| "Keep a custom range to 62 days or less." | Make two reports. |
| "No attendance recorded for [name] in this period." | Check the dates and the intern. |
| The total is lower than expected | Look for **Pending** rows. They add nothing until decided. |
| A cell in the CSV starts with an apostrophe | Cells that start with `=`, `+`, `-` or `@` get an apostrophe so Excel never runs them as a formula. This is on purpose. |
| An intern's days before their start date are missing | That is correct. Only days from the start date count. |

![A wrong date range](images/reports-5-bad-range.png)

*A To date before the From date shows a red message (1).*

## If something looks wrong, tell IT

- The CSV will not download.
- The preview total does not match the intern's profile after you reload.
- "Something went wrong" with a **Reference**.
