// Takes the screenshots for the HR guide (docs/hr-guide/images/).
//
//   npm run docs:screenshots
//
// It starts the app in SAMPLE DATA mode (USE_MOCK_APIS=1, no database), opens
// each page in headless Chromium at 1280x800 (phone pages at 390x844),
// optionally draws a red outline and a number badge on what the guide talks
// about (CSS and a few elements injected into the page; nothing is added to the
// app), and writes docs/hr-guide/images/<topic>-<step>.png.
//
// It never touches a real database: the database variables are removed from the
// server's environment, and the script stops if the app does not say it is
// showing sample data. It is not part of `npm test`, `npm run test:e2e` or CI.
//
// Options (environment): HR_GUIDE_PORT (default 3410), HR_GUIDE_ONLY (a
// comma-separated list of file name prefixes, e.g. "interns-,reports-").
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "docs", "hr-guide", "images");
const port = Number(process.env.HR_GUIDE_PORT || 3410);
const base = `http://127.0.0.1:${port}`;
const only = (process.env.HR_GUIDE_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run with NODE_ENV=production.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// The shots. Each one: file, path, optional viewport, optional `before` (page
// actions such as opening a dialog), `marks` (numbered red outlines), `full`
// (whole page instead of the first screen).
// A mark is [selectorOrLocatorFn, number].
// ---------------------------------------------------------------------------
const byRole = (role, name, opts = {}) => (page) => page.getByRole(role, { name, ...opts }).first();
const byLabel = (label) => (page) => page.getByLabel(label).first();
const byText = (text, opts = {}) => (page) => page.getByText(text, opts).first();
const css = (selector) => (page) => page.locator(selector).first();

// The sample HR team page uses names and addresses that look like real staff.
// They are swapped for obviously made-up ones in the picture (the page in the
// browser is changed, not the app).
const SWAPS = [
  ["clarisse.villanueva@toprealty.ph", "casey.morgan@example.com"],
  ["ramon.cruz@toprealty.ph", "robin.lee@example.com"],
  ["clarisse@toprealty.ph", "casey@example.com"],
  ["hr@toprealty.ph", "hr.staff@example.com"],
  ["it@toprealty.ph", "it.staff@example.com"],
  ["Clarisse Villanueva", "Casey Morgan"],
  ["Ramon Cruz", "Robin Lee"],
  ["Paolo Santos", "Pat Rivera"],
];

async function sanitize(page) {
  await page.evaluate((swaps) => {
    const fix = (text) => swaps.reduce((out, [from, to]) => out.split(from).join(to), text);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const next = fix(node.nodeValue || "");
      if (next !== node.nodeValue) node.nodeValue = next;
    }
    for (const el of document.querySelectorAll("[placeholder],[title],[aria-label],input")) {
      for (const attr of ["placeholder", "title", "aria-label"]) {
        const value = el.getAttribute(attr);
        if (value) el.setAttribute(attr, fix(value));
      }
    }
  }, SWAPS);
  // Stop if anything that looks like a real company address is left.
  const left = await page.evaluate(() => {
    const text = document.body.innerText + " " + [...document.querySelectorAll("[placeholder]")].map((e) => e.getAttribute("placeholder")).join(" ");
    return /@toprealty\.ph/i.test(text);
  });
  if (left) throw new Error("A company email address is still on the page.");
}

const SHOTS = [
  // ---- Sign in -------------------------------------------------------------
  {
    file: "sign-in-1-form",
    path: "/sign-in",
    marks: [[byLabel("Email"), 1], [byLabel("Password"), 2], [byRole("button", "Sign in"), 3]],
  },
  {
    file: "sign-in-2-empty",
    path: "/sign-in",
    before: async (page) => {
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("alert").first().waitFor();
    },
    marks: [[css("#signin-error, [role=alert]"), 1]],
  },
  {
    file: "sign-in-3-reset-link",
    path: "/set-password?token=demo-hr-reset",
    marks: [[css("#setpw-password"), 1], [css("#setpw-repeat"), 2], [byRole("button", "Save new password"), 3]],
  },
  {
    file: "sign-in-4-setup-link-hr",
    path: "/set-password?token=demo-hr",
    marks: [[css("#setpw-password"), 1], [css("#setpw-repeat"), 2], [byRole("button", "Save password and sign in"), 3]],
  },
  { file: "sign-in-5-link-expired", path: "/set-password?token=expired" },
  { file: "sign-in-6-sign-out", path: "/hr", marks: [[css('button[aria-label="Sign out"]'), 1]] },

  // ---- Overview ------------------------------------------------------------
  {
    file: "overview-1-page",
    path: "/hr",
    full: true,
    marks: [
      [css("[aria-labelledby=needs-you-title]"), 2],
      [css("[aria-labelledby=office-today-title]"), 3],
      [css("[aria-labelledby=hours-title]"), 4],
      [byRole("link", "Reviews", { exact: false }), 5],
    ],
  },
  {
    file: "overview-2-kpis",
    path: "/hr",
    marks: [[(page) => page.locator("main").getByText("In office now").locator("xpath=ancestor::*[contains(@class,'grid') or self::section or self::dl][1]"), 1]],
  },
  {
    file: "overview-3-finishing-soon",
    path: "/hr",
    full: true,
    before: async (page) => {
      await page.getByRole("tab", { name: "Finishing soon" }).click();
    },
    marks: [[byRole("tab", "Finishing soon"), 1]],
  },

  // ---- Attendance ----------------------------------------------------------
  {
    file: "attendance-1-list",
    path: "/hr/attendance",
    marks: [[css("form:has(#attendance-filter-status) input[type=search]"), 1], [css("#attendance-filter-status"), 2], [css("#attendance-filter-from"), 3], [byRole("link", "Ana Reyes"), 4]],
  },
  {
    file: "attendance-2-filter-held",
    path: "/hr/attendance?status=review",
    marks: [[css("#attendance-filter-status"), 1]],
  },
  {
    file: "attendance-3-session",
    path: "/hr/attendance?session=sess-ana-oct16",
    full: true,
    marks: [[css("#session-detail"), 1]],
  },
  {
    file: "attendance-4-held-session",
    path: "/hr/attendance?session=sess-luis-oct16",
    full: true,
    marks: [[byRole("button", "Ask Luis for a correction"), 1]],
  },
  {
    file: "attendance-5-refused-scan",
    path: "/hr/attendance?session=scan-carlo-oct19",
    full: true,
    marks: [[css("#session-detail"), 1]],
  },

  // ---- Reviews -------------------------------------------------------------
  {
    file: "reviews-1-queue",
    path: "/hr/reviews",
    marks: [[css('nav[aria-label="Review status"]'), 1], [byRole("link", "Ana Reyes"), 2], [css("#review-filter-jev"), 3]],
  },
  {
    file: "reviews-2-waiting-on-intern",
    path: "/hr/reviews?tab=intern",
    marks: [[css('nav[aria-label="Review status"]'), 1]],
  },
  {
    file: "reviews-3-request",
    path: "/hr/reviews/corr-oct15",
    full: true,
    marks: [[css("[aria-labelledby=change-title]"), 1], [css("[aria-labelledby=jev-title]"), 3], [css("[aria-labelledby=evidence-title]"), 4]],
  },
  {
    file: "reviews-4-decide",
    path: "/hr/reviews/corr-oct15",
    before: async (page) => {
      await page.getByLabel(/Decision note/i).fill("Approved. Confirmed with the team lead that the meeting ran until 6 PM.");
      await page.locator("#decision-note").scrollIntoViewIfNeeded();
    },
    marks: [
      [css("#decision-note"), 1],
      [byRole("button", "Ask for more info"), 2],
      [byRole("button", "Reject"), 3],
      [byRole("button", "Approve correction"), 4],
    ],
  },
  {
    file: "reviews-5-approved",
    path: "/hr/reviews/corr-oct15",
    before: async (page) => {
      await page.getByLabel(/Decision note/i).fill("Approved. Confirmed with the team lead that the meeting ran until 6 PM.");
      await page.getByRole("button", { name: "Approve correction" }).click();
      await page.getByRole("status").filter({ hasText: "Approved." }).waitFor();
      await page.getByRole("status").filter({ hasText: "Approved." }).scrollIntoViewIfNeeded();
    },
    marks: [[(page) => page.getByRole("status").filter({ hasText: "Approved." }), 1]],
  },
  {
    file: "reviews-6-empty-note",
    path: "/hr/reviews/corr-oct15",
    before: async (page) => {
      await page.getByRole("button", { name: "Reject" }).click();
      await page.getByText("Write a short note").waitFor();
      await page.locator("#decision-note").scrollIntoViewIfNeeded();
    },
    marks: [[byText("Write a short note"), 1]],
  },
  {
    file: "reviews-7-manual-review",
    path: "/hr/reviews/corr-bea-oct14",
    full: true,
    marks: [[css("[aria-labelledby=jev-title]"), 1]],
  },
  {
    file: "reviews-8-changed",
    path: "/hr/reviews/corr-oct15?conflict=1",
    before: async (page) => {
      await page.getByText("This request changed while you were reading it").scrollIntoViewIfNeeded();
    },
    marks: [[(page) => page.getByRole("alert").filter({ hasText: "This request changed" }), 1]],
  },

  // ---- Interns -------------------------------------------------------------
  {
    file: "interns-1-directory",
    path: "/hr/interns",
    marks: [[byRole("button", "Add intern"), 1], [css('nav[aria-label="Account status"]'), 2], [css("form:has(#intern-filter-department) input[type=search]"), 3], [css("#intern-filter-department"), 4]],
  },
  {
    file: "interns-2-add-empty",
    path: "/hr/interns",
    before: async (page) => {
      await page.getByRole("button", { name: "Add intern" }).click();
    },
    dialog: true,
    marks: [[css("#intern-name"), 1], [css("#intern-email"), 2], [css("#intern-department"), 3], [css("#intern-hours"), 4], [css("#intern-start"), 5], [css("#intern-end"), 6]],
  },
  {
    file: "interns-3-add-filled",
    path: "/hr/interns",
    before: async (page) => {
      await page.getByRole("button", { name: "Add intern" }).click();
      const d = page.locator("dialog[open]");
      await d.getByLabel("Full name").fill("Sam Villanueva");
      await d.getByLabel("Email").fill("sam.villanueva@example.com");
      await d.getByLabel("Department").selectOption("Marketing");
      await d.getByLabel("Start date").fill("2026-12-14");
      await d.getByLabel("End date").fill("2027-04-30");
    },
    dialog: true,
    marks: [[byRole("button", "Create and send link"), 1]],
  },
  {
    file: "interns-4-added",
    path: "/hr/interns",
    before: async (page) => {
      await page.getByRole("button", { name: "Add intern" }).click();
      const d = page.locator("dialog[open]");
      await d.getByLabel("Full name").fill("Sam Villanueva");
      await d.getByLabel("Email").fill("sam.villanueva@example.com");
      await d.getByLabel("Department").selectOption("Marketing");
      await d.getByLabel("Start date").fill("2026-12-14");
      await d.getByRole("button", { name: "Create and send link" }).click();
      await d.getByRole("status").waitFor();
    },
    dialog: true,
    marks: [[(page) => page.locator("dialog[open]").getByRole("status"), 1]],
  },
  {
    file: "interns-5-add-errors",
    path: "/hr/interns",
    before: async (page) => {
      await page.getByRole("button", { name: "Add intern" }).click();
      await page.locator("dialog[open]").getByRole("button", { name: "Create and send link" }).click();
      await page.locator("#intern-name-error").waitFor();
    },
    dialog: true,
    marks: [[css("#intern-name-error"), 1]],
  },
  {
    file: "interns-6-pending",
    path: "/hr/interns?tab=pending",
    marks: [[byRole("button", "Resend"), 1]],
  },
  {
    file: "interns-7-row-menu",
    path: "/hr/interns",
    before: async (page) => {
      await page.getByRole("button", { name: "More actions for Ana Reyes" }).click();
    },
    marks: [[css("ul[id]:not([hidden])"), 1]],
  },
  {
    file: "interns-8-profile",
    path: "/hr/interns/ana-reyes",
    full: true,
    marks: [
      [css("[aria-labelledby=profile-hours-title]"), 1],
      [css("[aria-labelledby=profile-internship-title]"), 2],
      [css('section[aria-label="Records"]'), 3],
    ],
  },
  {
    file: "interns-9-account",
    path: "/hr/interns/ana-reyes",
    before: async (page) => {
      await page.getByRole("button", { name: "Sign out all devices" }).scrollIntoViewIfNeeded();
    },
    marks: [
      [byRole("button", "Edit internship"), 1],
      [byRole("button", "Sign out all devices"), 2],
      [byRole("button", "Send password reset link"), 3],
      [byRole("button", "Disable account"), 4],
      [byRole("button", "Delete intern"), 5],
    ],
  },
  {
    file: "interns-10-edit",
    path: "/hr/interns/ana-reyes",
    before: async (page) => {
      await page.getByRole("button", { name: "Edit internship" }).click();
    },
    dialog: true,
    marks: [[css("#edit-intern-name"), 1], [css("#edit-intern-email"), 2], [css("#edit-intern-hours"), 3], [css("#edit-intern-end"), 4], [css("#edit-intern-status"), 5]],
  },
  {
    file: "interns-11-disable",
    path: "/hr/interns/ana-reyes",
    before: async (page) => {
      await page.getByRole("button", { name: "Disable account" }).click();
    },
    dialog: true,
    marks: [[(page) => page.locator("dialog[open]").getByRole("button", { name: "Disable account" }), 1]],
  },
  {
    file: "interns-12-delete",
    path: "/hr/interns/ana-reyes",
    before: async (page) => {
      await page.getByRole("button", { name: "Delete intern" }).click();
      await page.locator("#delete-confirm-name").fill("Ana Reyes");
    },
    dialog: true,
    marks: [[css("#delete-confirm-name"), 1], [(page) => page.locator("dialog[open]").getByRole("button", { name: "Delete intern" }), 2]],
  },
  {
    file: "interns-13-refused-scans",
    path: "/hr/interns/ana-reyes",
    before: async (page) => {
      await page.locator("#profile-refused-title").scrollIntoViewIfNeeded();
    },
    marks: [[css("[aria-labelledby=profile-refused-title]"), 1]],
  },
  {
    file: "interns-14-profile-corrections",
    path: "/hr/interns/ana-reyes",
    before: async (page) => {
      await page.getByRole("tab", { name: /Corrections/ }).click();
    },
    marks: [[byRole("tab", /Corrections/), 1]],
  },

  // ---- Reports and DTR -----------------------------------------------------
  {
    file: "reports-1-page",
    path: "/hr/reports",
    marks: [[css("#dtr-subject"), 1], [css("fieldset:has(input[name=period])"), 2], [byRole("link", "Export CSV"), 4], [byRole("button", "Update preview"), 3]],
  },
  {
    file: "reports-2-table",
    path: "/hr/reports?subject=ana-reyes&period=month&options=1&each=1&pending=1",
    full: true,
    marks: [[css("#dtr-title"), 1]],
  },
  {
    file: "reports-3-custom",
    path: "/hr/reports?subject=ana-reyes&period=custom&from=2026-10-01&to=2026-10-19&options=1&each=1&pending=1",
    marks: [[css("fieldset:has(input[name=period])"), 1]],
  },
  {
    file: "reports-4-department",
    path: "/hr/reports?subject=department%3AMarketing&period=month&options=1&each=1&pending=1",
    full: true,
    marks: [[css("#dtr-subject"), 1]],
  },
  {
    file: "reports-5-bad-range",
    path: "/hr/reports?subject=ana-reyes&period=custom&from=2026-10-20&to=2026-10-01&options=1",
    marks: [[css("#dtr-range-error"), 1]],
  },
  {
    file: "reports-6-holidays",
    path: "/hr/reports?subject=ana-reyes&period=custom&from=2026-08-21&to=2026-08-31&options=1&each=1&pending=1",
    full: true,
    marks: [
      [css('tbody tr:has-text("Ninoy Aquino Day")'), 1],
      [css('tbody tr:has-text("National Heroes Day")'), 2],
    ],
  },

  // ---- Audit log -----------------------------------------------------------
  {
    file: "audit-1-page",
    path: "/hr/audit",
    marks: [[css("form:has(#audit-filter-who) input[type=search]"), 1], [css("#audit-filter-who"), 2], [css("#audit-filter-category"), 3], [byRole("link", "Export CSV"), 4]],
  },
  {
    file: "audit-2-filtered",
    path: "/hr/audit?category=policy",
    marks: [[css("#audit-filter-category"), 1]],
  },

  // ---- Setup: office and QR -----------------------------------------------
  {
    file: "setup-1-office",
    path: "/hr/setup",
    full: true,
    marks: [[css("#office-radius"), 1], [css("#office-accuracy"), 2], [css("#office-networks"), 3], [byRole("button", "Save location"), 4]],
  },
  {
    file: "setup-2-pin",
    path: "/hr/setup",
    before: async (page) => {
      await page.getByText("Edit pin coordinates and time zone").click();
      await page.locator("#office-latitude").scrollIntoViewIfNeeded();
    },
    marks: [[css("details"), 1]],
  },
  {
    file: "setup-10-wifi",
    path: "/hr/setup",
    before: async (page) => {
      await page.locator("#office-networks").scrollIntoViewIfNeeded();
    },
    marks: [[css("#office-networks"), 1], [(page) => page.getByRole("button", { name: /Add this network/ }), 2]],
  },
  {
    file: "setup-11-wifi-added",
    path: "/hr/setup",
    before: async (page) => {
      await page.getByRole("button", { name: /Add this network/ }).click();
      await page.getByRole("button", { name: "Save location" }).scrollIntoViewIfNeeded();
    },
    marks: [[css("#office-networks"), 1], [byRole("button", "Save location"), 2]],
  },
  {
    file: "setup-3-qr-table",
    path: "/hr/setup",
    before: async (page) => {
      await page.locator("#qr-title").scrollIntoViewIfNeeded();
    },
    marks: [[byRole("link", "Print all"), 1], [byRole("button", "Rotate all"), 2], [byRole("button", "Add checkpoint"), 3], [css('table tbody tr:first-child'), 4]],
  },
  {
    file: "setup-4-add-checkpoint",
    path: "/hr/setup",
    before: async (page) => {
      await page.getByRole("button", { name: "Add checkpoint" }).click();
    },
    dialog: true,
    marks: [[css("#checkpoint-name"), 1], [css("#checkpoint-action"), 2], [css("#checkpoint-expiry"), 3]],
  },
  {
    file: "setup-5-rotate-one",
    path: "/hr/setup",
    before: async (page) => {
      await page.getByRole("button", { name: "Rotate code" }).first().click();
    },
    dialog: true,
    marks: [[(page) => page.locator("dialog[open]").getByRole("button", { name: "Rotate now" }), 1]],
  },
  {
    file: "setup-6-rotate-all",
    path: "/hr/setup",
    before: async (page) => {
      await page.getByRole("button", { name: "Rotate all" }).click();
    },
    dialog: true,
    marks: [[(page) => page.locator("dialog[open]").getByRole("button", { name: "Rotate all now" }), 1]],
  },
  {
    file: "setup-7-rotated",
    path: "/hr/setup",
    before: async (page) => {
      await page.getByRole("button", { name: "Rotate all" }).click();
      await page.locator("dialog[open]").getByRole("button", { name: "Rotate all now" }).click();
      await page.locator("dialog[open]").getByRole("status").waitFor();
    },
    dialog: true,
    marks: [[(page) => page.locator("dialog[open]").getByRole("link", { name: "Print all new posters" }), 1]],
  },
  {
    file: "setup-8-revoke",
    path: "/hr/setup",
    before: async (page) => {
      await page.getByRole("button", { name: "Revoke" }).first().click();
    },
    dialog: true,
    marks: [[(page) => page.locator("dialog[open]").getByRole("button", { name: "Revoke permanently" }), 1]],
  },
  {
    file: "setup-9-print",
    path: "/hr/setup/qr/chk-main-in-v2/print",
    before: async (page) => {
      await page.locator("svg[role=img]").first().waitFor();
    },
    marks: [[byRole("button", "Print this code"), 1], [byRole("button", "Download SVG"), 2]],
  },

  // ---- Setup: policies -----------------------------------------------------
  {
    file: "policies-1-draft",
    path: "/hr/setup/policies",
    full: true,
    marks: [
      [css('nav[aria-label="Policy versions"]'), 1],
      [css('input[type=date]'), 2],
      [css('[aria-label="Workdays"]'), 3],
      [css("[aria-label=Rounding]"), 4],
      [byRole("button", "Save draft"), 5],
      [byRole("button", "Publish version 3"), 6],
    ],
  },
  {
    file: "policies-2-publish",
    path: "/hr/setup/policies",
    before: async (page) => {
      await page.getByRole("button", { name: "Publish version 3" }).click();
    },
    dialog: true,
    marks: [[(page) => page.locator("dialog[open]").getByRole("button", { name: "Publish and lock" }), 1]],
  },
  {
    file: "policies-3-locked",
    path: "/hr/setup/policies?version=2",
    full: true,
    marks: [[css('section[aria-label="Version 2"]'), 1]],
  },

  // ---- Setup: holidays -----------------------------------------------------
  {
    file: "setup-holidays",
    path: "/hr/setup/holidays",
    full: true,
    marks: [
      [css("#holidays-year"), 1],
      [(page) => page.getByRole("button", { name: /Load PH holidays/ }), 2],
      [css("[aria-labelledby=add-holiday-title]"), 3],
    ],
  },

  // ---- Setup: departments and team ----------------------------------------
  {
    file: "departments-1-page",
    path: "/hr/setup/departments",
    marks: [[css("#department-name"), 1], [byRole("button", "Add department"), 2]],
  },
  {
    file: "team-1-page",
    path: "/hr/setup/team",
    full: true,
    marks: [[(page) => page.getByRole("button", { name: /Add HR/ }), 1]],
  },
  {
    file: "team-2-invite",
    path: "/hr/setup/team",
    before: async (page) => {
      await page.getByRole("button", { name: /Add HR/ }).first().click();
    },
    dialog: true,
    marks: [],
  },

  // ---- Troubleshooting -----------------------------------------------------
  { file: "troubleshooting-1-not-found", path: "/hr/this-page-does-not-exist" },

  // ---- What interns see (phone size) --------------------------------------
  { file: "intern-1-home", path: "/dashboard", viewport: PHONE, full: true },
  { file: "intern-2-history", path: "/history", viewport: PHONE, full: true },
  { file: "intern-3-corrections", path: "/corrections", viewport: PHONE, full: true },
  { file: "intern-4-new-correction", path: "/corrections/new", viewport: PHONE, full: true },
  { file: "intern-5-set-password", path: "/set-password?token=demo-intern", viewport: PHONE, full: true },
];

// ---------------------------------------------------------------------------

async function isUp(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return res.status < 500;
  } catch {
    return false;
  }
}

async function startSampleServer() {
  if (await isUp(`${base}/api/v1/health`)) {
    console.error(`Something is already running on port ${port}. Stop it, or set HR_GUIDE_PORT to a free port.`);
    process.exit(1);
  }
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/DATABASE|DIRECT_URL|SECRET|SMTP|QR_SIGNING|CRON|BOOTSTRAP|E2E_/i.test(key)) delete env[key];
  }
  Object.assign(env, { USE_MOCK_APIS: "1", DATABASE_URL: "", PORT: String(port), NEXT_TELEMETRY_DISABLED: "1" });
  const nextBin = require.resolve("next/dist/bin/next");
  const child = spawn(process.execPath, [nextBin, "dev", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (chunk) => (log += chunk));
  child.stderr.on("data", (chunk) => (log += chunk));
  const started = Date.now();
  while (!(await isUp(`${base}/api/v1/health`))) {
    if (child.exitCode !== null) throw new Error(`The sample server stopped:\n${log}`);
    if (Date.now() - started > 120_000) throw new Error(`The sample server did not start:\n${log}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return child;
}

/** Draws the red outlines and number badges. Injected into the page only. */
async function drawMarks(page, locators) {
  const boxes = [];
  for (const [locator, n] of locators) {
    const el = locator.first();
    if ((await el.count()) === 0) {
      throw new Error(`Cannot find the element to mark (${n}).`);
    }
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const handle = await el.elementHandle();
    boxes.push([handle, n]);
  }
  await page.evaluate((items) => {
    const COLOR = "#e11d48";
    for (const [el, n] of items) {
      el.style.setProperty("outline", `3px solid ${COLOR}`, "important");
      el.style.setProperty("outline-offset", "2px", "important");
      const host = el.closest("dialog[open]") || document.body;
      const hostRect = host.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      const badge = document.createElement("div");
      badge.textContent = String(n);
      const scrollX = host === document.body ? window.scrollX : 0;
      const scrollY = host === document.body ? window.scrollY : 0;
      const left = rect.left - (host === document.body ? 0 : hostRect.left) + scrollX;
      const top = rect.top - (host === document.body ? 0 : hostRect.top) + scrollY;
      Object.assign(badge.style, {
        position: "absolute",
        left: `${Math.max(2, left - 12)}px`,
        top: `${Math.max(2, top - 12)}px`,
        width: "26px",
        height: "26px",
        borderRadius: "13px",
        background: COLOR,
        color: "#fff",
        font: "700 14px/26px system-ui, sans-serif",
        textAlign: "center",
        zIndex: "2147483647",
        boxShadow: "0 1px 3px rgba(0,0,0,.35)",
        pointerEvents: "none",
      });
      badge.setAttribute("data-guide-badge", "1");
      host.appendChild(badge);
    }
  }, boxes);
}

let sharp = null;
try {
  sharp = (await import("sharp")).default;
} catch {
  // Optional: without it the PNGs are saved as Chromium makes them (larger).
}

async function shrink(file) {
  if (!sharp) return;
  const input = await sharp(file).toBuffer();
  const output = await sharp(input).png({ palette: true, quality: 85, effort: 9, compressionLevel: 9 }).toBuffer();
  if (output.length < input.length) writeFileSync(file, output);
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const shots = only.length ? SHOTS.filter((s) => only.some((prefix) => s.file.startsWith(prefix))) : SHOTS;
  if (!only.length) {
    for (const name of readdirSync(outDir)) if (name.endsWith(".png")) rmSync(join(outDir, name));
  }

  console.log("Starting the app in sample-data mode...");
  const server = await startSampleServer();
  const browser = await chromium.launch();
  let failed = 0;
  try {
    // The app must say it is showing sample data, or we stop.
    const probe = await (await fetch(`${base}/`)).text();
    if (!/fixture mode|UI fixture/i.test(probe)) {
      throw new Error("The app did not say it is in sample-data mode. Stopping.");
    }

    for (const shot of shots) {
      const context = await browser.newContext({
        viewport: shot.viewport ?? DESKTOP,
        deviceScaleFactor: 1,
        locale: "en-US",
        timezoneId: "Asia/Manila",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      page.setDefaultTimeout(60_000);
      try {
        await page.goto(`${base}${shot.path}`, { waitUntil: "load" });
        await page.waitForLoadState("networkidle").catch(() => {});
        // Hide the Next.js dev badge and the sample-data banner: they are not part of the real app.
        await page.addStyleTag({
          content: "[data-dev-banner], nextjs-portal, [data-nextjs-toast] { display: none !important; } *, *::before, *::after { caret-color: transparent !important; animation: none !important; transition: none !important; }",
        });
        if (shot.before) await shot.before(page);
        await sanitize(page);
        if (shot.full && !shot.dialog) {
          // Make the window as tall as the page, so the sidebar fills the picture.
          const size = page.viewportSize();
          for (let i = 0; i < 2; i += 1) {
            const height = await page.evaluate(() => document.documentElement.scrollHeight);
            await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
            await page.waitForTimeout(150);
          }
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        if (shot.marks?.length) {
          await drawMarks(
            page,
            shot.marks.map(([pick, n]) => [typeof pick === "string" ? page.locator(pick) : pick(page), n]),
          );
        }
        const file = join(outDir, `${shot.file}.png`);
        await page.screenshot({ path: file });
        await shrink(file);
        console.log(`  ${shot.file}.png (${Math.round(statSync(file).size / 1024)} kB)`);
      } catch (error) {
        failed += 1;
        console.error(`  FAILED ${shot.file}: ${String(error.message).split("\n")[0]}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else server.kill();
  }
  if (failed) {
    console.error(`${failed} screenshot(s) failed.`);
    process.exit(1);
  }
  console.log("Done.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
