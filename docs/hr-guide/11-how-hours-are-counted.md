# 11. How credit and hours are counted

[Back to the guide](README.md)

## What this is for

An intern asks, "Why did I only get 7h 57m?" This page explains how the app turns scans into **credited hours**, so you can answer.

The same calculation is used on every page: Attendance, the intern profile, Overview, DTR reports and the CSV. It always gives the same answer for the same scans.

## The rules, in plain words

The rules come from the **policy** ([Policies](09-setup-policies.md)). The sample policy (version 2) says:

| Rule | Sample value |
| --- | --- |
| Workdays | Monday to Friday |
| Schedule | 09:00 to 18:00 |
| Break | 60 minutes, taken between 12:00 and 14:00 |
| A gap between sessions counts toward the break | Yes |
| Daily cap | 8h 00m |
| Rounding | None, whole minutes |

For each day, the app works in this order:

1. **Keep only the time inside the schedule.** Time before 09:00 or after 18:00 does not count. Arriving at 08:30 earns nothing extra.
2. **Take off the break, once.** The break is 60 minutes. If the intern scanned out and back in during the break window (12:00 to 14:00), that **gap counts** toward the break. Only the **rest** of the break is taken off. If there was no gap, the full 60 minutes is taken off.
3. **Apply the daily cap.** No more than 8h 00m a day.
4. **Round once.** With "None", whole minutes are kept.

The result is the **credited** time for that day. Credited hours across all days add up to the intern's total.

Only **finished** sessions count. An open session (no Time out yet) and a held session add **nothing** until they are finished or corrected.

## Worked examples (sample policy)

**Example 1: one session, no scan-out for lunch.** Ana Reyes, Oct 16. Time in 09:01, Time out 18:04.

| Step | Minutes | Time |
| --- | --- | --- |
| Total time (09:01 to 18:04) | 543 | 9h 03m |
| Inside the schedule (09:01 to 18:00) | 539 | 8h 59m |
| Break taken off (no gap, so the full break) | −60 | |
| After break | 479 | 7h 59m |
| Cap 8h 00m | not reached | |
| **Credited** | **479** | **7h 59m** |

This is what the sample **Attendance** card shows: *Total time 9h 03m, Credited 7h 59m*.

**Example 2: two sessions, a long lunch gap.** Time in 08:52, Time out 12:00. Time in 13:03, Time out 18:21.

| Step | Minutes | Time |
| --- | --- | --- |
| Inside the schedule: 09:00 to 12:00, plus 13:03 to 18:00 | 180 + 297 = 477 | 7h 57m |
| The gap, 12:00 to 13:03, is 63 minutes. It is inside the break window and at least 60 | gap 63 | |
| Break still owed | 60 − 63 → 0 | |
| **Credited** | **477** | **7h 57m** |

The early 8 minutes and the late 21 minutes do not count. The policy page shows this very example.

**Example 3: a gap that is a little short.** Time in 08:58, Time out 12:01. Time in 13:00, Time out 17:30.

| Step | Minutes | Time |
| --- | --- | --- |
| Inside the schedule: 09:00 to 12:01, plus 13:00 to 17:30 | 181 + 270 = 451 | 7h 31m |
| The gap, 12:01 to 13:00, is 59 minutes | gap 59 | |
| Break still owed | 60 − 59 = 1 | |
| **Credited** | **450** | **7h 30m** |

**Example 4: the same day with rounding.** Take Example 2 (477 minutes) and change **Rounding**:

| Rounding | Credited |
| --- | --- |
| None, whole minutes | 7h 57m |
| Round down to 5 minutes | 7h 55m |
| Round down to 15 minutes | 7h 45m |
| Nearest 15 minutes | 8h 00m |

Rounding is done **once** on the day's total, never on each session.

## Things that surprise people

| Question | Answer |
| --- | --- |
| "I worked until 18:30." | Only time until 18:00 counts (the schedule end). The DTR note says **Trimmed to schedule**. |
| "I only worked 09:00 to 14:00 and did not take a break." | The full break is still taken off once a day, even on a short day. 09:00 to 14:00 is 5h 00m, minus 1h break, credits 4h 00m. If this is not what Top Realty wants, change the break in the policy. |
| "I forgot to scan out." | The session is open and adds nothing. Send a correction ([Reviews](04-reviews.md)). |
| "I scanned out after midnight." | The session is **held for review** with no credit, until a correction is approved. |
| "Why does it say 7h 59m, not 8h?" | The break is always taken off and the schedule ends at 18:00. A 09:01 start loses a minute. |
| "Today is not counted yet." | An open session counts only after Time out. |
| "The policy changed. Did my old days change?" | No. Each office day keeps the version it started under. |

## Hours progress and pace

- **Credited** is the total of all credited days.
- **Remaining** is **Required hours** minus credited.
- **Pace** compares the intern with an even spread: required hours divided by the workdays from the start to the end date, multiplied by the workdays so far. If the intern has less than that, the page shows how many hours behind (`−41h`). **Red** means 8 hours or more behind, a full workday.
- With **no end date** there is no pace.
- Workdays follow the active policy (Monday to Friday in the sample), **minus** any office holidays listed in [Policies and Holidays](09-setup-policies.md).
- An **unworked holiday** is excluded from workdays and pace, does not count as a missed day, and earns no automatic hours.
- If an intern **works on a holiday**, their Time in and Time out are credited normally under the active policy, and the DTR notes `Holiday: [Name]`.

## Correction previews

When an intern asks for a correction, the request page shows what the day would be worth: "If approved" with the credited time before and after. Approving applies exactly that.

## If something looks wrong, tell IT

- The number on one page does not match another page for the same intern and day.
- A credited time that does not follow these steps. Give IT the intern, the date, and the times you see.
