# Testing the intern scan screen on real phones

Phones only allow the camera and location on **HTTPS** pages, so opening `http://<laptop-ip>:3000` on a phone shows "This page needs a secure connection". Use one of the two options below. With no `DATABASE_URL` (or `USE_MOCK_APIS=1`) the development server uses a **mock server**: the camera, location prompt and layout are real, only the save is simulated. With a database configured, scans are real and Developer tools are not shown.

## 1. Get the app onto the phone over HTTPS

**Option A: same Wi-Fi, self-signed certificate**

1. Run `npm run dev:phone` (Next.js creates a local certificate the first time; allow Node through Windows Firewall if asked).
2. Find the laptop's Wi-Fi IP (`ipconfig` → IPv4 Address), then open `https://<that-ip>:3000/scan` on the phone.
3. Accept the warning once:
   - iPhone Safari: **Show Details › visit this website**.
   - Android Chrome: **Advanced › Proceed**.

**Option B: a tunnel with a trusted certificate (smoothest on iPhone)**

Run `npm run dev`, then start a tunnel such as Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:3000`) and open the `https://….trycloudflare.com/scan` address it prints. Anyone with the link can reach your dev server while the tunnel runs, so stop it when you're done.

## 2. Scan

The order is: read the code, take a selfie, check location, save.

- Open `/scan/test-codes` on the laptop screen and point the phone at the **IN** or **OUT** code.
- Or open **Developer tools** at the bottom of the scan screen and tap **IN code** / **OUT code** to skip the camera.
- Pick what the mock server answers under **Server outcome**:

| Outcome | What you should see |
|---|---|
| `ok` | Selfie → Checking → Time in saved (or Time out saved with today's hours) |
| `outside` | Not saved · outside the office area, with distance and accuracy |
| `accuracy` | Not saved · location isn't precise enough |
| `invalid-qr` / `expired-qr` | Not saved · wrong or replaced code |
| `timeout` | After 12 s: Couldn't confirm → **Check again** finds the saved scan |
| `lost` | After 12 s: Couldn't confirm → **Check again** says it wasn't saved |
| `session-expired` | Not saved · signed out, with a Sign in button |

Also in Developer tools: **Start already timed in** (tests the OUT flow) and **Turn the camera off**.

## 3. What to check on each phone

Test at least one iPhone (Safari) and one Android phone (Chrome). If you can, also open the link from **Messenger** (in-app browser) and on **Samsung Internet**.

- [ ] Header clears the notch / Dynamic Island; tab bar sits above the home indicator (iPhone) and the gesture bar (Android).
- [ ] Nothing jumps when Safari's or Chrome's address bar collapses while scrolling.
- [ ] The scan screen fits without scrolling in portrait, including small phones (iPhone SE, 360-wide Androids).
- [ ] The **rear** camera starts, the preview fills the dark frame, and it doesn't go fullscreen (iPhone).
- [ ] After the code is read, the **front** camera starts for the selfie, then the rear camera works again on the next scan (check iPhone especially).
- [ ] Staying on the selfie screen for a minute still saves. After three minutes the scan asks you to start again.
- [ ] If the selfie camera cannot start, nothing is saved and a correction link is offered.
- [ ] First visit: camera and location prompts appear; **Don't Allow** shows the right steps for that phone; after fixing, **Try again** works.
- [ ] Switching to another app and back restarts the camera (no black preview).
- [ ] A QR read gives a short buzz on Android (iPhone has no web vibration).
- [ ] With iPhone **Precise Location** off, a scan fails with the accuracy message rather than saving.
- [ ] Inside Messenger or Facebook, the screen says to open the page in Safari or Chrome.
- [ ] Text never zooms in when tapping a field (iPhone).

### Home, History and Corrections

In fixture mode these show sample data, and sending a correction or a reply isn't saved.

- [ ] Home, History and Corrections scroll smoothly; the tab bar stays put while scrolling.
- [ ] History: tapping a day row opens its correction (Oct 15) or a new request for that day (Oct 9).
- [ ] Request a correction: the date and time pickers open the phone's native picker (iPhone wheels, Android clock); with the keyboard open, the field you're typing in stays visible and **Send to HR** is reachable by scrolling.
- [ ] Submitting with mistakes shows the errors and jumps to the first one; a valid request shows **Sent to HR**.
- [ ] Correction detail: the reply box isn't hidden behind the keyboard, and a sent reply appears at the bottom of the conversation.

### Sign-in, set password and first run

In fixture mode these use a mock instead of Better Auth, so nothing is saved:

| Page | Try |
| --- | --- |
| `/sign-in` | Any email and password signs in (an email starting with `hr` goes to `/hr`). The password `wrong` shows the error. |
| `/set-password?token=demo-intern` | Intern setup (Rina): tick the privacy box, then continues to the camera and location steps. |
| `/set-password?token=demo-hr` | HR setup: goes straight to `/hr`. |
| `/set-password?token=expired` | The expired-link screen. |
| `/welcome/camera`, `/welcome/location` | The first-run permission steps on their own. |

- [ ] Sign in: the navy band runs up under the status bar / notch; the email field opens the email keyboard with no auto-capital or autocorrect.
- [ ] iCloud Keychain (iPhone) and Google Password Manager (Android) offer to fill on sign-in, and offer to save (or suggest a strong password) on set password, with the right email.
- [ ] The eye button shows and hides the password; the checklist ticks as you type.
- [ ] With the keyboard open, **Sign in** / **Save and continue** can be reached by scrolling.
- [ ] Camera step: **Allow camera** brings up the phone's prompt; **Don't Allow** shows the steps for that phone, and **Try again** works after fixing.
- [ ] Location step: the precise-location tip matches the phone (iPhone: Precise: On; Android: Precise, not Approximate). **Don't Allow** opens Location is off; **I turned it on, check again** goes to Home once allowed.
- [ ] Small phones: the illustration is left out and both buttons are visible without scrolling. Tall phones show it.
- [ ] Opening the setup link from Messenger: the camera step says to open the page in Safari or Chrome.

## 4. Against the real server (before the pilot)

- [ ] A real Time in and Time out at the entrance, from the printed posters.
- [ ] A scan from outside the office area is refused.
- [ ] A phone whose clock is a few minutes off can still scan.
- [ ] HR sees both photos and the distance on the record.
- [ ] `/privacy` opens without signing in.

Report problems with the phone model, OS version, browser and a screenshot.
