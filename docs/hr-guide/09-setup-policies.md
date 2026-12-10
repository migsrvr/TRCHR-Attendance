# 9. Setup: Policies and Holidays

[Back to the guide](README.md)

## Part 1. Policies

### What this is for

A **policy** is the set of rules that turns an intern's scans into **credited hours**: the schedule, the break, the daily cap, and rounding. Read [How hours are counted](11-how-hours-are-counted.md) first if you are new to it.

Policies have **versions**. You never edit a published version. You make a new **draft**, set when it starts, and **publish** it. Old days keep the version they started under.

**Only HR can draft or publish.** IT sees the page as "View only".

A blue **Example values** notice shows while only the initial default policy exists. Once HR publishes their own policy version, the notice disappears.

### Steps

### 1. See the versions

Press **Policies** in the menu (under **Setup**).

![The policies page with a draft](images/policies-1-draft.png)

*Policies. 1 is the version list, 2 is the start date, 3 is the workdays and times, 4 is rounding, 5 saves the draft, 6 publishes.*

The list on the left (1) shows each version and its state:

| State | Meaning |
| --- | --- |
| **Draft** | Being edited. Not used yet |
| **Active** | The version in effect today. Locked |
| **Scheduled** | Published for a future day ("Starts Dec 10, 2026 · locked"). Not used until then |
| **Replaced** | Replaced by a later version. Locked |

Press a version to open it. A locked version shows its rules and a worked example, but cannot be edited.

![A locked version](images/policies-3-locked.png)

*Version 2 is Active and locked (1). It says how many sessions use it.*

### 2. Start a draft

1. Press **New draft from v2** (top right). It copies the latest version. This button shows only when there is no draft already.
2. The draft opens. A line says "Copied from version 2 · no changes yet".

### 3. Choose the start date

In **Applies from** (2), pick the first office day that uses this version.

**The start date must be tomorrow or later.** If you pick today or an earlier day, the page says **"Pick a date from tomorrow on."** and the buttons stay off. A draft made on an earlier day opens on tomorrow by default.

Days before the start date keep the old version. Nothing is recalculated.

### 4. Change the rules

| Row | What you set | Notes |
| --- | --- | --- |
| **Schedule** | The workdays (Mon to Sun buttons) and the start and end time | Only time inside these hours counts. The end can be midnight ("24:00") |
| **Break** | Break minutes (0 to 120), and the time window it is taken in | Taken off once a day, never twice |
| **Count time out during the break window toward the required break** | A tick box | If ticked, a gap between two sessions inside the window counts toward the break |
| **Daily cap** | The most hours credited in one day, for example `8h 00m` | |
| **Rounding** | None, Round down to 5 minutes, Round down to 15 minutes, Nearest 15 minutes | Done once on the day's total |
| **After midnight** | Fixed | Sessions that end on the next day are held for review with no credit. Overnight scans always require HR review |

Anything you change is marked **Changed · was ...** (for example "Changed · was 'None, whole minutes'").

The box **Worked example with these rules** at the bottom updates as you type. It shows how the rules credit one sample day, step by step. Check it before you publish.

### 5. Save or publish

- **Save draft** (5): keeps your changes. You can come back. You see "Draft saved".
- **Publish version 3** (6): opens a confirm box.

![Publish confirm](images/policies-2-publish.png)

*The confirm box. Press Publish and lock (1).*

Press **Publish and lock**. You see "Version 3 is published and locked. Office days from Dec 10 use it; earlier days keep their version."

**Publishing cannot be undone.** A published version can never be edited. To change it later, make a new draft.

If the start date is still ahead, the version shows as **Scheduled**, and turns **Active** on its start day.

## What you will see (sample)

The sample draft, version 3, with rounding changed to "Round down to 5 minutes":

```
Sessions 08:52-12:00 and 13:03-18:21
Inside schedule                      7h 57m
Break still owed (63-min gap covers it)   0h 00m
Round down to 5 minutes              7h 55m
Credited                             7h 55m
```

## Common problems

| Message or problem | What to do |
| --- | --- |
| "Pick a date from tomorrow on." | Choose tomorrow or a later date. |
| "Pick the date it applies from." | The date box is empty. |
| "Pick at least one workday." | Turn on at least one day. |
| "Enter a start and end time." / "The schedule must end after it starts." | Fix the times. |
| "Use a break between 0 and 120 minutes." | Fix the break. |
| "Enter a daily cap like 8h 00m." | Type the cap as `8h 00m` or `8`. |
| "Daily cap must be a multiple of 15 minutes for this rounding setting." | Change the cap or the rounding. |
| "Fix the fields above to see the example." | A field has an error. Look for the red text. |
| The **Save draft** and **Publish** buttons are grey | A field has an error, or the start date is wrong. |
| I cannot find the New draft button | A draft already exists. Open it from the list. |

### If something looks wrong, tell IT

- "The database needs an update. Tell IT."
- A published version does not show as Active on its start day.
- Interns' hours changed for days that already passed. Publishing should never do this.

---

## Part 2. Holidays

### What this is for

**Holidays** (`/hr/setup/holidays`) lets you list the days when the office is closed or interns are not expected to report.

- Unworked holidays are **excluded** from workday counts, pace, and correction review overdue counts.
- On Intern History and [DTR reports](06-reports-dtr.md), an unworked holiday shows as a muted **Holiday** row with `—` credited and no missing-day warning.
- If an intern **works on a holiday**, their Time in and Time out still credit hours normally using the active policy, and the DTR notes `Holiday: [Name]`.

**Only HR can add, edit, delete, or load holidays.** IT sees the page as "View only".

### Steps

Press **Holidays** in the menu (under **Setup**).

![The office holidays page](images/setup-holidays.png)

*Holidays. 1 picks the year, 2 loads standard Philippine holidays for that year, 3 adds a single holiday or closure.*

#### 1. Load standard Philippine holidays for a year

1. Choose the **Year** (1).
2. Press **Load PH holidays for [Year]** (2).
3. The app adds the standard nationwide Philippine regular and special non-working holidays for that year. Any holiday you already added on the same date is kept — nothing is duplicated or overwritten.

**Note:** Movable Islamic holidays (**Eid al-Fitr** and **Eid al-Adha**) and local city or provincial proclamations are announced each year. Add them manually using **Add holiday** once proclaimed.

#### 2. Add a holiday or office closure

1. Under **Add holiday** (3), choose the **Date**.
2. Type the **Name** (for example `Typhoon suspension` or `Eid al-Fitr`).
3. Choose the **Type**:
   - **Regular holiday** — nationwide regular holiday (e.g., New Year's Day, Independence Day, Christmas Day).
   - **Special non-working day** — nationwide special non-working holiday (e.g., Ninoy Aquino Day, All Saints' Day, Christmas Eve).
   - **Office closure** — ad-hoc office closure (e.g., typhoon suspension, building maintenance, year-end break).
4. Press **Add holiday**.

#### 3. Edit or delete a holiday

- Press **Edit** on a row to change its date, name, or type inline, then press **Save**.
- Press **Delete** on a row, confirm in the dialog, and the date counts as a regular workday again (if it falls on a scheduled policy workday). Any attendance already recorded on that date is kept.

#### Retroactive edits

Adding, editing, or deleting a holiday takes effect **right away** across workday counts, pace, Intern History, and DTR reports — including for past dates (for example, adding a typhoon suspension the next morning). Hours already credited from scans on that date are never deleted.

### Common problems (Holidays)

| Message or problem | What to do |
| --- | --- |
| "A holiday is already listed on that date." | Each date can have one holiday entry. Press **Edit** on the existing row instead. |
| "Enter a holiday name." / "Choose a valid calendar date." | Fill in both Date and Name before pressing **Add holiday**. |
| The buttons are hidden and the page says **View only** | You are signed in as IT. Only HR can change office holidays. |
| "The database needs an update. Tell IT." | Tell IT to apply the latest database migration (`0006_office_holidays`). Other pages keep working in the meantime. |
