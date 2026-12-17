# 10. Setup: Departments, and the HR and IT team

[Back to the guide](README.md)

## Part 1. Departments

### What this is for

Departments are the groups interns belong to, for example Finance or Marketing. They are used in filters, the Overview and DTR exports. **Only HR can change them.** IT sees the page as "View only".

### Steps

Press **Departments** in the menu (under **Setup**).

![The departments page](images/departments-1-page.png)

*Departments. 1 is the name box, 2 is Add department.*

The table shows each department, its **Active interns** (and "+1 setting up" for pending accounts), **Finished** interns, and **Status**.

**Add a department**

1. Type the name in **Department name** (1). Names must be unique, 2 to 60 characters.
2. Press **Add department** (2).
3. You see "Marketing added. It shows in the Add intern form right away."

**Rename**

1. Press **Rename** on the row.
2. Type the new name. Press **Save**.
3. You see "Renamed to ... Past attendance shows the new name too."

**Deactivate**

1. Press **Deactivate** on the row.
2. Read the box: "It will be hidden from the Add intern form. Existing interns and historical attendance records keep their department."
3. Press **Deactivate**. The status becomes "Inactive since [date]".

**Reactivate**: press **Reactivate** on an inactive row. You see "... is active again and shows in the Add intern form."

**Move an intern to another department:** do it from the intern's profile, with **Edit internship** ([Interns](05-interns.md)). Earlier days stay under the old department in reports.

### Sample

| Department | Active interns | Finished | Status |
| --- | --- | --- | --- |
| Finance | 4 | 2 | Active |
| Marketing | 8 | 2 | Active |
| Admin | 0 | 1 | Inactive since Aug 1 |

### Common problems

| Message | What to do |
| --- | --- |
| "Enter a name of at least 2 characters." | Type a longer name. |
| "Keep the name under 60 characters." | Shorten it. |
| "A department already has that name." | Use another name, or reactivate the old one. |
| The Add intern form has no department to pick | Add one here first. |

## Part 2. HR and IT team

### What this is for

This page lists the **HR** and **IT** accounts. Here you invite people, send links, sign people out, and switch accounts off or on.

- **HR** reviews corrections, manages interns, exports DTR reports and changes the office setup.
- **IT** sees every page and manages accounts, but **cannot** review corrections, change setup or see selfies.

**Only IT manages IT accounts.** HR sees IT rows with "Managed by IT" and no buttons. This is so HR cannot switch off the people who watch over HR. The one exception: HR may invite the **first** IT account while no IT account is active or waiting for setup.

HR and IT accounts are **never deleted**, so the audit log always shows who approved or changed something. Nobody can disable the last active HR account, or the last active IT account once there is one. (Until the first IT account is invited, there is no IT account at all.)

### Add an HR person

1. Press **Add HR user** (1). If you may invite IT too, the button says **Add HR or IT user** and a **Role** choice appears.
2. Fill in **Full name** and **Work email**.
3. Press **Create and send link**.
4. You see "Invited [name]. A setup link is on its way to [email]." The person shows as **Setup pending**.

![The team page](images/team-1-page.png)

*HR and IT team. 1 adds a person. Each row has its own buttons. (Names and emails in the picture are made up.)*

![The invite form](images/team-2-invite.png)

*The invite form.*

If the email cannot be sent, the person is still added. You see "... was added, but the email couldn't be sent. Check the mail settings, then use Resend link." Tell IT.

### The row buttons

| Button | When | What it does |
| --- | --- | --- |
| **Resend link** | Setup pending | Sends a fresh setup link. The old one stops working |
| **Send password reset link** | Active | Sends a reset link ("Sent a password reset link to ...") |
| **Sign out** | Active | Signs them out of all devices |
| **Disable** | Active | Opens a confirm box. They are signed out at once and cannot open HR pages. Audit records stay |
| **Reactivate** | Disabled | They can sign in again |
| **Managed by IT** | IT rows, seen by HR | Nothing. Only IT can change these |

**Disable** is grey for your own account, and for the last active HR or IT account.

### Sample

| Name | Role | Status | Last sign-in |
| --- | --- | --- | --- |
| Casey Morgan | HR | Setup pending (link sent Oct 18) | Never |
| Robin Lee | HR | Disabled | Sep 14, 17:10 |
| Pat Rivera | IT | Active | Oct 16, 09:30 |

(Made up.)

### Common problems

| Problem | What to do |
| --- | --- |
| "Enter their full name." / "Enter a valid email address." | Fix the field. |
| "That email already has an account." | That person already has an account. Use the right row. |
| **Disable** is grey | It is your own account, or the last active one of its kind. Ask someone else to do it. |
| Someone cannot get in | Send a reset link ([Sign in](01-sign-in.md)). Check they are **Active**, not **Disabled**. |

### If something looks wrong, tell IT

- Setup emails never arrive for anybody.
- An account you did not create appears in the list. Tell IT at once.
- You need an IT account changed. Only IT can do it.
