# 4. Reviews: correction requests

[Back to the guide](README.md)

## What this is for

An intern who forgot to scan, or whose scan failed, sends a **correction request**: the times they say are right, and why. **Reviews** is where you decide. Only HR can decide. IT can read requests but cannot decide them.

Three choices:

- **Approve correction**: the proposed times are used. The day is recalculated at once.
- **Reject**: the recorded times stay as they are.
- **Ask for more info**: you send the intern a question. The request waits for their reply.

You always write a **decision note**. The intern reads it.

## Steps

### 1. Open the queue

Press **Reviews**. The number next to it is how many things wait for you.

![The review queue](images/reviews-1-queue.png)

*The queue. 1 is the four tabs, 2 opens a request, 3 filters by Suggested category.*

The tabs:

| Tab | What is in it |
| --- | --- |
| **Waiting on you** | Requests you must decide. This is the one to work through |
| **Waiting on intern** | You asked a question and the intern has not answered |
| **Decided** | Approved and rejected requests |
| **All** | Everything |

When an intern replies, the request moves back to **Waiting on you**.

Each row shows the intern, the date, the request ("Add Time out 18:05", "Missing day 09:00–18:00"), the **Suggested category** (or "Manual review"), the status (**Pending**, **Overdue (3+ days)**, or **Held for review**), and how long it has waited. The queue is **oldest first**. Do the oldest first.

The search box and the **Department** and **Suggested category** lists (**Any suggestion**, **Suggested**, **Manual review**) narrow the queue.

![Waiting on intern tab](images/reviews-2-waiting-on-intern.png)

*The Waiting on intern tab (1).*

### 2. Open a request and read it

Press the intern's name.

![A correction request](images/reviews-3-request.png)

*A request. 1 is the change, 3 is the Suggested category card, 4 is the scan evidence.*

Read these parts in order:

1. **The change** (1). **Recorded now** against **If approved**: Time in, Time out, and the credited time before and after. The bars show both on the day. The text below says how the intern's total hours would move (for example "from 312h 30m to 320h 31m of 486h").
2. **Explanation and comments**. The intern's reason (**Missed Time out**, **Missed Time in**, **Scan or GPS problem**, **Scanned wrong code**, or **Other**), and any questions and answers.
3. **Scan evidence** (4). The scans for that day: the time, the checkpoint, the **distance** against the radius, the **accuracy**, the result, and photos with **Live photo checked** (HR only). If the intern never scanned, it says so (for example "No scans recorded on Oct 15, accepted or refused.").
4. **History**. Each step, with dates.
5. **Suggested category** (3). An advisory helper (Jev) reads the request and suggests a **Category** with a **% match** (for example `91% match`) and a **Details completeness** bar. It is **Advisory only** — it never approves, rejects, or changes hours. If the intern updated the request after the last check, the card shows **Previous reading (outdated)** while a fresh check is queued. If it says **Manual review**, no suggestion is available; decide from the explanation and scans. You can press **Retry Jev reading** (HR only) or decide at once.

![Manual review](images/reviews-7-manual-review.png)

*When the reader could not read a request, the card says Manual review (1).*

### 3. Decide

1. Click in **Decision note** (1). Write at least 5 characters. Say why, in plain words. Maximum 2,000 characters.
2. Press one button:
   - **Ask for more info** (2)
   - **Reject** (3)
   - **Approve correction** (4)

![The decision form](images/reviews-4-decide.png)

*Write the note first (1), then choose a button (2, 3 or 4).*

After you press a button you see a green message:

| Choice | Message | What happens |
| --- | --- | --- |
| **Approve correction** | "Approved. The day is recalculated and the intern sees your note." | The times change. A revision is saved. The original scans stay as they are |
| **Reject** | "Rejected. The recorded times stay as they are and the intern sees your note." | Nothing changes |
| **Ask for more info** | "Sent back to the intern with your question. It returns here when they reply." | The status is **Waiting on intern** for you, and **Reply needed** for the intern |

![After approving](images/reviews-5-approved.png)

*The message after Approve correction (1).*

**Write a useful note.** Good: "Approved. Confirmed with the team lead that the meeting ran until 6 PM." Good for a question: "Which meeting was this, and who was with you?" Not good: "ok".

### What "Reply needed" means

**Reply needed** is the word the **intern** sees when you asked for more info. It means "HR is waiting for your answer." On your side the same request says **Waiting on intern**. When they answer, it returns to **Waiting on you**.

### 4. Held sessions

A session held for review (for example a Time out after midnight) also needs you. It shows in **Waiting on you** (see "Time out after midnight" in the sample above) and in **Needs you** on Overview.

1. Open the held session from **Needs you** or from **Attendance**.
2. Press **Ask [name] for a correction** ([Attendance](03-attendance.md)).
3. When the intern sends the request, it comes to **Reviews**. Decide it as above.

## What you will see (sample)

```
CORRECTION REVIEWS   4 waiting on you · 2 waiting on interns
Waiting on you 4 | Waiting on intern 2 | Decided 38 | All 44

Ana Reyes   Oct 15  Add Time out 18:05            JEV Missed Time out      Overdue (3+ days)  4d
Paolo Cruz  Oct 16  Change Time in to 08:40       JEV Scan or GPS problem  Pending            3d
Bea Santos  Oct 14  Missing day 09:00-18:00       Manual review            Pending            2d
Luis Ramos  Oct 16  Time out after midnight 00:40 Manual review            Held for review    2d
```

## Common problems

| Message or problem | What it means | What to do |
| --- | --- | --- |
| "Write a short note. The intern sees it with your decision." | The note is under 5 characters. | Write more. |
| "This request changed while you were reading it" | The intern edited the request after you opened it. Nothing was saved. | Press **Refresh request**, read it again, then decide. |
| "This correction request has already been finalized." | Someone already decided it. | Reload. Check **Decided**. |
| "Approved times overlap another attendance session." | The approved times would overlap another session that day. | Reject, or ask the intern to change the request. |
| The buttons are grey | The request is not open any more, or it changed. | Refresh the page. |
| You cannot decide | You are signed in as IT. Only HR can decide. | Ask an HR person. |
| The reading says Manual review | The helper could not read it. | Decide yourself. It never blocks you. |

![The "changed while you were reading" message](images/reviews-8-changed.png)

*If the request changed, nothing is saved (1). Refresh and read it again.*

![A decision without a note](images/reviews-6-empty-note.png)

*Pressing a button with no note shows a red message (1).*

## If something looks wrong, tell IT

- The page says **Something went wrong**. Give IT the **Reference**.
- A decision does not save after you refresh and try again.
- The credited time after approval is not what the page said it would be.
