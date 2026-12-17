#!/usr/bin/env node
/**
 * Runs the database and real-mode tests against the throwaway Docker PostgreSQL
 * in compose.test.yml, then tidies up.
 *
 *   node scripts/test-db.mjs integration   database tests (tests/integration)
 *   node scripts/test-db.mjs e2e-real      real-mode browser tests (tests/e2e-real)
 *   node scripts/test-db.mjs all           unit, then integration, then real mode; stops at the first failure
 *   node scripts/test-db.mjs clean         remove test leftovers and stop the database
 *
 * Every database URL is set here and overrides .env, so a run can never reach Neon.
 * On success: a short summary goes to test-summaries/ (git-ignored, newest 20 kept),
 * and test outputs, the real-mode build and the database container are removed.
 * On failure: everything is kept for debugging; `npm run test:clean` removes it later.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Relative to ROOT (the working directory of every command run here).
const COMPOSE = ["compose", "-f", "compose.test.yml"];
const SUMMARY_DIR = path.join(ROOT, "test-summaries");
const KEEP_SUMMARIES = 20;
const BIN = path.join(ROOT, "node_modules", ".bin");

const DB = {
  test: "postgresql://postgres:postgres@127.0.0.1:5433/trchr_test?schema=public",
  e2e: "postgresql://postgres:postgres@127.0.0.1:5433/trchr_e2e?schema=public",
};
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function assertLocal(url) {
  const host = new URL(url).hostname;
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`Refusing to run tests against ${host}: test databases must be on this machine.`);
  }
}

function run(command, args, env = process.env, { capture = false } = {}) {
  const options = { cwd: ROOT, env, stdio: capture ? "pipe" : "inherit", encoding: "utf8" };
  // .cmd shims (vitest, prisma, playwright) need a shell on Windows; paths with spaces are quoted by the caller.
  const result =
    process.platform === "win32"
      ? spawnSync([command, ...args].join(" "), { ...options, shell: true })
      : spawnSync(command, args, options);
  if (result.error) throw result.error;
  return result;
}

const bin = (name) => path.join(BIN, process.platform === "win32" ? `${name}.cmd` : name);
const quote = (p) => (process.platform === "win32" ? `"${p}"` : p);

function dbUp() {
  const r = run("docker", [...COMPOSE, "up", "-d", "--wait"]);
  if (r.status !== 0) {
    throw new Error("Could not start the test database. Is Docker Desktop running?");
  }
}

function dbDown() {
  run("docker", [...COMPOSE, "down", "--remove-orphans"], process.env, { capture: true });
}

function removeOutputs({ build }) {
  for (const dir of ["test-results", "playwright-report", "blob-report", ...(build ? [".next"] : [])]) {
    rmSync(path.join(ROOT, dir), { recursive: true, force: true });
  }
  for (const entry of readdirSync(tmpdir())) {
    if (entry.startsWith("trchr-e2e-camera-") || entry.startsWith("trchr-test-report-")) {
      rmSync(path.join(tmpdir(), entry), { recursive: true, force: true });
    }
  }
}

function git(args) {
  const r = run("git", args, process.env, { capture: true });
  return r.status === 0 ? r.stdout.trim() : "unknown";
}

function fmtMs(ms) {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}

/** Reads a Vitest JSON report into counts, failures and slowest tests. */
function readVitest(file) {
  const report = JSON.parse(readFileSync(file, "utf8"));
  const tests = report.testResults.flatMap((f) =>
    f.assertionResults.map((t) => ({
      name: `${path.relative(ROOT, f.name).replaceAll("\\", "/")} > ${t.fullName}`,
      status: t.status,
      ms: t.duration ?? 0,
    })),
  );
  return {
    passed: report.numPassedTests,
    failed: report.numFailedTests,
    skipped: report.numPendingTests + (report.numTodoTests ?? 0),
    tests,
  };
}

/** Reads a Playwright JSON report into counts, failures and slowest tests. */
function readPlaywright(file) {
  const report = JSON.parse(readFileSync(file, "utf8"));
  const tests = [];
  const walk = (suite, prefix) => {
    const title = suite.title ? [...prefix, suite.title] : prefix;
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const results = t.results ?? [];
        tests.push({
          name: [...title, spec.title].join(" > "),
          status: t.status === "skipped" ? "skipped" : spec.ok ? "passed" : "failed",
          ms: results.reduce((sum, r) => sum + (r.duration ?? 0), 0),
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, title);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  return {
    passed: tests.filter((t) => t.status === "passed").length,
    failed: tests.filter((t) => t.status === "failed").length,
    skipped: tests.filter((t) => t.status === "skipped").length,
    tests,
  };
}

function writeSummary(suite, ok, ms, stats, note) {
  mkdirSync(SUMMARY_DIR, { recursive: true });
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const lines = [
    `# ${suite}: ${ok ? "passed" : "FAILED"}`,
    "",
    `- When: ${now.toLocaleString()}`,
    `- Branch: ${git(["branch", "--show-current"])} (${git(["rev-parse", "--short", "HEAD"])})`,
    `- Duration: ${fmtMs(ms)}`,
  ];
  if (stats) {
    lines.push(`- Tests: ${stats.passed} passed, ${stats.failed} failed, ${stats.skipped} skipped`);
    const failed = stats.tests.filter((t) => t.status === "failed");
    if (failed.length) lines.push("", "## Failed", "", ...failed.map((t) => `- ${t.name}`));
    const slowest = [...stats.tests].filter((t) => t.status === "passed").sort((a, b) => b.ms - a.ms).slice(0, 5);
    if (slowest.length) lines.push("", "## Slowest", "", ...slowest.map((t) => `- ${fmtMs(t.ms)}: ${t.name}`));
  }
  if (note) lines.push("", note);
  const file = path.join(SUMMARY_DIR, `${stamp}_${suite}.md`);
  writeFileSync(file, `${lines.join("\n")}\n`);

  const old = readdirSync(SUMMARY_DIR).filter((f) => f.endsWith(".md")).sort().reverse().slice(KEEP_SUMMARIES);
  for (const f of old) rmSync(path.join(SUMMARY_DIR, f), { force: true });
  return path.relative(ROOT, file);
}

const KEPT_NOTE =
  "Outputs were kept for debugging: test-results/ (traces, screenshots) and the test database container. " +
  "Run `npm run test:clean` when done.";

function runSuite(suite) {
  const started = Date.now();
  const reportDir = path.join(tmpdir(), `trchr-test-report-${process.pid}-${suite}`);
  mkdirSync(reportDir, { recursive: true });
  const reportFile = path.join(reportDir, "report.json");
  let result;
  let read;
  let usesDb = true;

  if (suite === "unit") {
    usesDb = false;
    // Unit tests skip the database suites without TEST_DATABASE_URL; clear it so .env cannot enable them.
    const env = { ...process.env, TEST_DATABASE_URL: "" };
    result = run(quote(bin("vitest")), ["run", "--reporter=default", "--reporter=json", `--outputFile=${quote(reportFile)}`], env);
    read = readVitest;
  } else if (suite === "integration") {
    assertLocal(DB.test);
    dbUp();
    const env = { ...process.env, DATABASE_URL: DB.test, DIRECT_URL: DB.test, TEST_DATABASE_URL: DB.test };
    const migrate = run(quote(bin("prisma")), ["migrate", "deploy"], env);
    if (migrate.status !== 0) {
      result = migrate;
    } else {
      result = run(
        quote(bin("vitest")),
        ["run", "tests/integration", "--no-file-parallelism", "--reporter=default", "--reporter=json", `--outputFile=${quote(reportFile)}`],
        env,
      );
    }
    read = readVitest;
  } else if (suite === "e2e-real") {
    assertLocal(DB.e2e);
    dbUp();
    // DATABASE_URL/DIRECT_URL too, so nothing the run starts falls back to .env.
    const env = {
      ...process.env,
      E2E_REAL_DATABASE_URL: DB.e2e,
      DATABASE_URL: DB.e2e,
      DIRECT_URL: DB.e2e,
      PLAYWRIGHT_JSON_OUTPUT_NAME: reportFile,
    };
    result = run(quote(bin("playwright")), ["test", "-c", "playwright.real.config.ts", "--reporter=list,json"], env);
    read = readPlaywright;
  } else {
    throw new Error(`Unknown suite: ${suite}`);
  }

  const ok = result.status === 0;
  let stats = null;
  try {
    if (existsSync(reportFile)) stats = read(reportFile);
  } catch {
    // A broken report should not hide the result; the summary just has no counts.
  }
  rmSync(reportDir, { recursive: true, force: true });

  const ms = Date.now() - started;
  if (ok) {
    if (usesDb) dbDown();
    removeOutputs({ build: suite === "e2e-real" });
  }
  const file = writeSummary(suite, ok, ms, stats, ok ? undefined : KEPT_NOTE);
  console.log(`\n${ok ? "✔" : "✘"} ${suite} ${ok ? "passed" : "failed"} in ${fmtMs(ms)}. Summary: ${file}`);
  if (!ok) console.log(KEPT_NOTE);
  return ok;
}

const command = process.argv[2];
try {
  if (command === "clean") {
    dbDown();
    removeOutputs({ build: true });
    console.log("Removed test outputs and stopped the test database.");
  } else if (command === "all") {
    for (const suite of ["unit", "integration", "e2e-real"]) {
      if (!runSuite(suite)) process.exit(1);
    }
  } else if (["unit", "integration", "e2e-real"].includes(command)) {
    if (!runSuite(command)) process.exit(1);
  } else {
    console.error("Usage: node scripts/test-db.mjs <integration|e2e-real|all|clean>");
    process.exit(2);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
