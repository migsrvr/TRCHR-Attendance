# 8. Setup: Office and QR

[Back to the guide](README.md)

## What this is for

**Office and QR** sets where a scan counts, which Wi-Fi is the office's, and which QR posters are valid. It also shows the policy in force.

**Only HR can change this page.** IT can open it ("View only") but the buttons are off.

A blue **Example values** notice appears on this page until HR saves the office's real settings for the first time. Once you confirm and save your settings, the notice goes away.

## A. Radius and GPS margin of error

A scan counts only when the phone's location is clearly inside the office radius (the phone is close enough to the office pin **and** its GPS margin of error is small enough).

1. Open **Office and QR**.
2. Under **Office location**, change **Accept radius** (1): metres from the office pin. You can use 10 to 500. The sample is 60.
3. Change **Max GPS margin of error** (2): metres. You can use 5 to 100. It must be **smaller** than the radius, or no scan could pass. The sample is 25.
4. Press **Save location** (4). It turns on after you change something.
5. You see "Saved. New scans use these settings." Scans already saved keep the rules they were checked with.

![The Office and QR page](images/setup-1-office.png)

*Office and QR. 1 is the radius, 2 is Max GPS margin of error, 3 is Office Wi-Fi IP addresses, 4 is Save location.*

The circle drawing shows the radius (outer ring) and the max GPS margin of error (small circle) to scale.

**A tip:** honest scans from the pavement or the parking lot are often 35 to 55 m from the pin. A 60 m radius lets them in. If you make it smaller, some honest scans will be refused.

### The office pin and time zone

The **Pin** shows the office location. Real coordinates are never shown in this guide.

1. Press **Edit pin coordinates and time zone**.
2. Change **Pin latitude**, **Pin longitude** or **Time zone** (for example `Asia/Manila`).
3. Press **Save location**.

![The pin fields](images/setup-2-pin.png)

*The pin fields (1) open under "Edit pin coordinates and time zone".*

Only change the pin if the office moves. The audit log records **that** the pin moved, never the coordinates.

## B. The Office Wi-Fi list

This is an extra check. Each scan comes from an internet address. If you list the office's addresses, a scan from **any other address** is still saved and counted, but it is **flagged** ("Not on office Wi-Fi") and appears in **Needs you** until you press **Mark checked**. If the list is **empty**, the check is **off**.

1. Under **Office Wi-Fi IP addresses** (1), type one IP address or range per line (ask IT for the office public IP). For example `203.0.113.7`.
2. **Quick way:** sit at an office computer on the office Wi-Fi, open this page, and press **Add this network** (2). It adds the address your computer is using.
3. Press **Save location**.

![The Wi-Fi list and the Add this network button](images/setup-10-wifi.png)

*1 is the list, 2 is Add this network. (The address in this picture is the computer used to make the picture. Yours will be your office's address.)*

![After pressing Add this network](images/setup-11-wifi-added.png)

*The address is added to the list (1). Press Save location (2).*

Notes:

- The address is the office's public internet address, not the Wi-Fi name. Ask IT or your internet provider if unsure.
- You can use ranges, at least `/16` for IPv4 and `/48` for IPv6. You can list up to 20.
- An office with more than one internet line needs each line added.
- Interns on **mobile data** will always be flagged. That is expected. Press **Mark checked** after you have looked.
- The check can be fooled. It helps you, it does not block anyone.

## C. QR posters

Interns scan a printed **QR poster** at the entrance. Each poster is a **checkpoint** carrying a **signed QR poster code** (never intern details): one for **Time in**, one for **Time out**.

![The QR checkpoints table](images/setup-3-qr-table.png)

*QR checkpoints. 1 Print all, 2 Rotate all, 3 Add checkpoint, 4 one checkpoint with Print, Rotate code and Revoke.*

The table shows each checkpoint's name, action (**Time in** / **Time out**), code (`IN · v2`), when it **Expires**, and its status (**Active** or **Revoked**).

### Print posters

1. Press **Print all** (1) for every active poster, one per page. Or press **Print** on one row.
2. On the print page, press **Print this code** (1). You can also press **Download SVG** (2) to save the poster as a picture.
3. Post the **Time in** poster and the **Time out** poster at the entrance.

![The print page for one poster](images/setup-9-print.png)

*A poster page. The code in this picture is a sample code and does not work.*

An expired poster cannot be printed ("This code has expired. Rotate first, then print the new poster.").

### Rotate: what it does to printed posters

**Rotating makes a new code and cancels the old one at once.** Every printed copy of the old code **stops working immediately**. Interns cannot scan until you post the new poster. So:

1. Print the new poster first (rotate, then print), **or** do it when nobody is arriving.
2. Swap the posters right away.
3. Throw the old paper away.

**Rotate one:** press **Rotate code** on a row. Choose **New code validity**. Press **Rotate now**. You see "v3 issued. Print and post it now." Press **Print v3**.

![Rotate one poster](images/setup-5-rotate-one.png)

*The warning is on the box. Press Rotate now (1) only when you can swap the poster.*

**Rotate all** (best for the monthly swap): press **Rotate all** (2 in the table picture). Choose **New poster validity** (30 days is recommended). Press **Rotate all now**. You see "Rotated all 2 active checkpoints. New posters are valid until ... Print and post them now." Press **Print all new posters**.

![Rotate all](images/setup-6-rotate-all.png)

*Rotate all (1).*

![After rotating all](images/setup-7-rotated.png)

*The result. Press Print all new posters (1).*

**When to rotate:** about once a month. The page warns you: "Monthly QR rotation due soon" when a poster expires in 7 days or less, and "Printed QR code expired" once it has. Rotate also if someone shares a photo of the poster.

### Add a checkpoint

Use it for a second entrance or a desk.

1. Press **Add checkpoint** (3).
2. Type a **Location label** (for example `3rd floor reception`), choose **Action** (Time in or Time out) and **Code validity**.
3. Press **Create checkpoint**. Then press **Print sheet**.

![Add checkpoint](images/setup-4-add-checkpoint.png)

*1 label, 2 action, 3 validity.*

### Revoke (permanent)

**Revoke** switches a checkpoint off for good. It cannot be turned on again. Printed copies stop working. Past scans stay in the history. To replace a poster, use **Rotate**, not Revoke.

![Revoke](images/setup-8-revoke.png)

*Revoke is permanent (1).*

## Sample

| Setting | Sample value |
| --- | --- |
| Accept radius | 60 m |
| Max GPS margin of error | 25 m |
| Office Wi-Fi | `203.0.113.7` (a documentation address) |
| Checkpoints | Main entrance, Time in, `IN · v2`, expires December 31, 2026 |

## Common problems

| Message or problem | What to do |
| --- | --- |
| "Use 10 to 500 metres." | The radius is out of range. |
| "Use 5 to 100 metres." | The accuracy is out of range. |
| "Must be smaller than the radius, or no scan could pass." | Make accuracy smaller than the radius. |
| "... is not an internet address or a range of at least /16 (IPv4) or /48 (IPv6)." | Check the address. A range must not be too wide. |
| "Office settings were changed by someone else. Refresh and retry." | Reload the page and save again. |
| Interns say "This code is no longer valid" | The poster was rotated or expired. Print and post the new one. |
| Interns say "That isn't an office attendance code" | They scanned something else. Show them the poster. |
| Many scans flagged "Not on office Wi-Fi" | The office internet address changed, or there is a second line. Add the new address. |

## If something looks wrong, tell IT

- **"The database needs an update. Tell IT."** The page still opens, but the Office Wi-Fi list cannot be read or changed until IT updates the database.
- **"QR signing keys are not set up. Tell IT."** Rotating and printing do not work until IT sets up the keys. Nothing was changed. The old posters still work.
- A page error with a **Reference**.
