# 12. What interns see and do

[Back to the guide](README.md)

## What this is for

Interns use the app on their **phone**. When an intern says "it did not work", this page tells you what they should have seen, so you can help.

The pictures below are phone-sized and use sample data.

## The four tabs

Interns have four tabs at the bottom: **Home**, **Scan**, **History**, **Corrections**.

![Intern Home](images/intern-1-home.png)

*Home. It shows today's status (In office since 08:57), the day bar, the big **Scan OUT** button, hours credited against required, and any open correction.*

- **Home**: today, hours so far, hours left, and the pace needed to finish on time.
- **Scan**: the camera for the QR poster.
- **History**: past days.
- **Corrections**: requests to HR.

![Intern History](images/intern-2-history.png)

*History lists each day with its times and credited hours. Unworked office holidays appear as muted **Holiday · [Name]** rows with `—` credited and no correction button.*

### Holidays on the intern's phone

- On **Home**, when today is a configured office holiday ([Policies and Holidays](09-setup-policies.md)), a quiet banner says: **"Today is a holiday · [Name] ([Type]). You don't need to scan in today; if you do work, your hours will still count."**
- On **History**, unworked holidays show as muted **`Holiday · [Name]`** rows with `—` credited and **no correction button**, so interns do not accidentally file missing-day requests for holidays. If an intern does work on a holiday, their times and credited hours show normally.

## First time: setting up

1. The intern opens the setup link from their email (works once, 3 days).
2. They type a password twice (10 characters or more, not their email).
3. They tick "I've read how my data is handled" (the [privacy notice](13-privacy-and-access.md)). This is required.
4. They press **Save and continue**. The app then asks to use the **camera** and **location**. They must press **Allow** on both.

![Intern setup page](images/intern-5-set-password.png)

*The intern's setup page ("Step 1 of 3").*

## How a scan works

An intern scans **twice a day**: the **IN** poster when they arrive and the **OUT** poster when they leave.

1. Open the app and press **Scan** (or **Scan OUT** on Home).
2. Point the camera at the poster. The screen says "Point your camera at the IN code".
3. The app takes a **selfie**. A real selfie is required. Nothing is saved without it.
4. The app checks the **location** once, at that moment.
5. The app saves the scan. The screen says "Checking your location" and "Saving your Time in". It also says "Not saved yet. Keep this screen open until you see your name and the time."
6. They see their name, the time, and the day's hours.

The whole scan must finish within **3 minutes** of reading the poster, or they start again.

Remember: a scan counts only when they are **inside the office radius** and the phone is accurate enough ([Office and QR](08-setup-office-and-qr.md)).

## When a scan fails

| Headline the intern sees | Meaning | What to tell them |
| --- | --- | --- |
| "You're outside the office area" | Too far from the pin. It shows their distance and the allowed distance. HR can see the attempt | Walk to the entrance and scan again |
| "Your location isn't precise enough" | The phone gave a rough location | Turn on precise location, step near the entrance or a window |
| "Camera photo couldn't be verified" / "We couldn't take your selfie" | A photo problem | Uncover the lens, stand in light, allow the camera |
| "Camera access is off" / "Location is off" | They pressed Don't allow | Turn it on in phone settings, then reload |
| "The camera is in use" | Another app uses it | Close other camera apps or video calls |
| "This code is no longer valid" | The poster was rotated | Post the new poster ([Office and QR](08-setup-office-and-qr.md)) |
| "That isn't an office attendance code" | They scanned something else | Show them the poster |
| "You're already timed in" / "You haven't timed in yet today" | Wrong poster | Scan the other one |
| "Your last day is still open" | They forgot to scan OUT yesterday | Scan OUT, then IN, then ask for a correction for that day |
| "This overlaps another record" | Times clash with another session | They file a correction |
| "Your internship hasn't started" / "has ended" | Outside their dates | Check the dates on their [profile](05-interns.md) |
| "You've been signed out" | Session ended | Sign in again |
| "No connection" | The phone had no signal | Check data or Wi-Fi |
| "Your scan may not have saved" with **Check again** | The connection dropped | Press **Check again**. It never counts twice |

Several of these screens offer **Request a correction**.

## Corrections: the intern's side

1. Open **Corrections** and press **New request**.

![Intern Corrections](images/intern-3-corrections.png)

*Corrections. "Open" requests are waiting. "Decided" shows Approved or Rejected with your note.*

2. Fill in the form: the **day**, **what happened** (**Missed Time out**, **Missed Time in**, **Scan or GPS problem**, **Scanned wrong code**, or **Other**), the **times**, and an **explanation** of at least 15 characters ("say what happened, and who can confirm it").

![The new correction form](images/intern-4-new-correction.png)

*The new request form.*

3. They press the submit button. They see "Sent to HR. HR will review it. Until then it adds no hours."
4. The request shows **Waiting on HR**. When you approve or reject it, they see your note.
5. If you **ask for more info**, their request shows **Reply needed**. They open it and reply. It then goes back to **Waiting on HR**. (Sample data has no request in this state, so there is no picture.)

A day can have only one open request. A new one for the same day replaces the old one.

## Common problems

| Intern says | What to do |
| --- | --- |
| "I cannot sign in" | Check the account is **Active** ([Interns](05-interns.md)). Send a reset link ([Sign in](01-sign-in.md)). |
| "My hours are not updating" | Hours count only after **Time out**. Check [Attendance](03-attendance.md) for an open session. |
| "I scanned but it says refused" | Open their profile, **Refused scans**, and read the reason and distance. |
| "I cannot scan, internship ended" | Edit the **End date** or status ([Interns](05-interns.md)) if it should continue. |
| "The poster does not scan" | Check it was printed full size and is not expired ([Office and QR](08-setup-office-and-qr.md)). |

## If something looks wrong, tell IT

- Many interns cannot scan at once. It may be the QR keys or the database.
- An intern sees "Something went wrong on our side" again and again.
