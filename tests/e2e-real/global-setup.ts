/**
 * Real-mode global setup: test inbox, migrated and seeded throwaway database,
 * then the production build of the app on APP_PORT. Returns the teardown.
 *
 * Every secret here is generated per run; none is real. All variables the app
 * reads are set explicitly, so values from a local .env file never leak in.
 */

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  APP_ORIGIN,
  APP_PORT,
  DEPARTMENT,
  HR_EMAIL,
  HR_NAME,
  MAIL_API_PORT,
  OFFICE,
  SMTP_PORT,
  realDatabaseUrl,
} from "./support/env";
import { startMailCapture } from "./support/mail-capture";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const LOG_DIR = path.join(ROOT, "test-results", "e2e-real-logs");
const SERVER_LOG = path.join(LOG_DIR, "app-server.log");

const bin = {
  prisma: path.join(ROOT, "node_modules/prisma/build/index.js"),
  tsx: path.join(ROOT, "node_modules/tsx/dist/cli.mjs"),
  next: path.join(ROOT, "node_modules/next/dist/bin/next"),
};

function secret(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}

function appEnv(databaseUrl: string, hrPassword: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
    TEST_DATABASE_URL: "",
    USE_MOCK_APIS: "0",
    BETTER_AUTH_SECRET: secret(),
    BETTER_AUTH_URL: APP_ORIGIN,
    APP_ORIGIN,
    VERCEL_URL: "",
    VERCEL_PROJECT_PRODUCTION_URL: "",
    QR_SIGNING_KEYS_JSON: JSON.stringify({ e2e1: secret() }),
    QR_SIGNING_KEY_SECRET: "",
    QR_ACTIVE_KID: "e2e1",
    QR_ISSUER: "trchr:office",
    QR_AUDIENCE: "trchr:attendance",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(SMTP_PORT),
    SMTP_USER: "",
    SMTP_PASS: "",
    SMTP_FROM: "Top Realty Attendance <no-reply@example.test>",
    SMTP_SECURITY: "none",
    CRON_SECRET: secret(16),
    PHOTO_RETENTION_DAYS: "60",
    TYPESAFE_JEV_API_KEY: "",
    JEV_MODE: "stub",
    BOOTSTRAP_HR_EMAIL: HR_EMAIL,
    BOOTSTRAP_HR_PASSWORD: hrPassword,
    BOOTSTRAP_HR_NAME: HR_NAME,
    BOOTSTRAP_OFFICE_NAME: "E2E Office",
    BOOTSTRAP_OFFICE_LAT: String(OFFICE.latitude),
    BOOTSTRAP_OFFICE_LNG: String(OFFICE.longitude),
    BOOTSTRAP_OFFICE_TZ: OFFICE.timeZone,
    BOOTSTRAP_OFFICE_RADIUS_METERS: "60",
    BOOTSTRAP_OFFICE_MAX_ACCURACY_METERS: "25",
    BOOTSTRAP_DEPARTMENTS: `${DEPARTMENT},Sales`,
    PORT: String(APP_PORT),
  };
}

function run(label: string, args: string[], env: NodeJS.ProcessEnv) {
  console.log(`[e2e-real] ${label}`);
  const result = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`[e2e-real] ${label} failed (exit ${result.status})`);
}

async function waitForReady(server: ChildProcess, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) break;
    try {
      const response = await fetch(`${APP_ORIGIN}/api/v1/health/ready`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  let tail = "";
  try {
    tail = readFileSync(SERVER_LOG, "utf8").split("\n").slice(-40).join("\n");
  } catch {
    // no log yet
  }
  throw new Error(`[e2e-real] the app did not become ready at ${APP_ORIGIN}.\n${tail}`);
}

function stop(server: ChildProcess) {
  if (server.exitCode !== null || !server.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {
      server.kill("SIGTERM");
    }
  }
}

export default async function globalSetup() {
  const databaseUrl = realDatabaseUrl();
  // Fixed so a rerun on the same throwaway database can still sign in (the seed never changes a password).
  const hrPassword = process.env.E2E_REAL_HR_PASSWORD || "E2e-only-hr-password";
  const env = appEnv(databaseUrl, hrPassword);

  const mail = await startMailCapture({ smtpPort: SMTP_PORT, apiPort: MAIL_API_PORT });
  let server: ChildProcess | null = null;

  try {
    run("prisma migrate deploy", [bin.prisma, "migrate", "deploy"], env);
    run("seed (prisma/seed.ts)", [bin.tsx, "prisma/seed.ts"], env);
    if (process.env.E2E_REAL_SKIP_BUILD === "1") {
      console.log("[e2e-real] E2E_REAL_SKIP_BUILD=1: using the existing .next build");
    } else {
      run("next build", [bin.next, "build"], env);
    }

    mkdirSync(LOG_DIR, { recursive: true });
    const log = createWriteStream(SERVER_LOG);
    console.log(`[e2e-real] next start on ${APP_ORIGIN} (log: ${path.relative(ROOT, SERVER_LOG)})`);
    server = spawn(process.execPath, [bin.next, "start", "-p", String(APP_PORT), "-H", "127.0.0.1"], {
      cwd: ROOT,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
    server.stdout?.pipe(log);
    server.stderr?.pipe(log);
    await waitForReady(server, 120_000);
  } catch (error) {
    if (server) stop(server);
    await mail.close();
    throw error;
  }

  // Read by the tests (workers inherit this process's environment).
  process.env.E2E_REAL_HR_PASSWORD = hrPassword;

  const started = server;
  return async () => {
    stop(started);
    await mail.close();
  };
}
