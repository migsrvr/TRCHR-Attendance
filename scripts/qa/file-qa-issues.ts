/**
 * Opens one GitHub issue per new finding from the nightly Claude QA run.
 *
 *   node scripts/qa/file-qa-issues.ts qa-output/findings.json [--dry-run]
 *
 * Needs the GitHub CLI with GH_TOKEN (issues: write) and GH_REPO set.
 * Each issue carries the label `qa-bot` and a hidden fingerprint; a finding
 * whose fingerprint is already on any qa-bot issue (open or closed) is skipped,
 * so closing an issue as "not a bug" keeps it from coming back.
 * Runs on Node 24 directly (type stripping), with no npm install.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const LABEL = "qa-bot";
/** Caps the issues one run can open, so a bad run can't flood the tracker. */
export const MAX_NEW_ISSUES = 5;

const SEVERITIES = ["high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Finding {
  readonly title: string;
  readonly severity: Severity;
  readonly area: string;
  readonly steps: readonly string[];
  readonly expected: string;
  readonly actual: string;
  readonly evidence?: string;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Keeps well-formed findings and drops the rest (the file is model output). */
export function parseFindings(raw: unknown): Finding[] {
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as { findings?: unknown })?.findings) ? (raw as { findings: unknown[] }).findings : [];
  const findings: Finding[] = [];
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const entry = item as Record<string, unknown>;
    const title = text(entry.title, 120);
    const severity = text(entry.severity, 10).toLowerCase() as Severity;
    const actual = text(entry.actual, 2000);
    if (!title || !actual || !SEVERITIES.includes(severity)) continue;
    findings.push({
      title,
      severity,
      area: text(entry.area, 80) || "general",
      steps: Array.isArray(entry.steps) ? entry.steps.map((step) => text(step, 300)).filter(Boolean).slice(0, 15) : [],
      expected: text(entry.expected, 1000),
      actual,
      evidence: text(entry.evidence, 1000) || undefined,
    });
  }
  return findings;
}

/** Same finding, same fingerprint: area plus title, ignoring case, numbers and punctuation. */
export function fingerprint(finding: Pick<Finding, "title" | "area">): string {
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[0-9a-f]{8,}/g, "")
      .replace(/\d+/g, "")
      .replace(/[^a-z]+/g, " ")
      .trim();
  return createHash("sha256").update(`${normalize(finding.area)}|${normalize(finding.title)}`).digest("hex").slice(0, 16);
}

export function fingerprintMarker(print: string): string {
  return `<!-- qa-bot-fingerprint: ${print} -->`;
}

/** Stops "@name" in model output from notifying GitHub users. */
function noMentions(value: string): string {
  return value.replace(/@(?=[A-Za-z0-9-])/g, "@​");
}

export function issueTitle(finding: Finding): string {
  return noMentions(`[QA ${finding.severity}] ${finding.title}`);
}

export function issueBody(finding: Finding, runUrl?: string): string {
  const lines = [
    "Found by the nightly Claude QA run against a throwaway copy of the app (real mode, test data only).",
    "Check it by hand before acting on it: this text was written by a model.",
    "",
    `**Area:** ${finding.area}`,
    `**Severity:** ${finding.severity}`,
    "",
    "### Steps",
    ...(finding.steps.length ? finding.steps.map((step, index) => `${index + 1}. ${step}`) : ["(none given)"]),
    "",
    "### Expected",
    finding.expected || "(not given)",
    "",
    "### Actual",
    finding.actual,
  ];
  if (finding.evidence) lines.push("", "### Evidence", finding.evidence);
  if (runUrl) lines.push("", `Run: ${runUrl}`);
  lines.push("", fingerprintMarker(fingerprint(finding)));
  return noMentions(lines.join("\n"));
}

/** Findings not already filed, without repeats within the run, most severe first. */
export function newFindings(findings: readonly Finding[], existingBodies: readonly string[]): Finding[] {
  const seen = new Set<string>();
  for (const body of existingBodies) {
    for (const match of body.matchAll(/qa-bot-fingerprint: ([0-9a-f]{16})/g)) seen.add(match[1]!);
  }
  const fresh: Finding[] = [];
  for (const finding of [...findings].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))) {
    const print = fingerprint(finding);
    if (seen.has(print)) continue;
    seen.add(print);
    fresh.push(finding);
  }
  return fresh;
}

function gh(args: string[]): string {
  const result = spawnSync("gh", args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`gh ${args[0]} ${args[1]} failed: ${result.stderr}`);
  return result.stdout;
}

function main() {
  const [file, ...flags] = process.argv.slice(2);
  if (!file) throw new Error("usage: node scripts/qa/file-qa-issues.ts <findings.json> [--dry-run]");
  const dryRun = flags.includes("--dry-run");
  const runUrl =
    process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : undefined;

  let raw: unknown = [];
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    console.log(`No readable findings file (${(error as Error).message}); nothing to file.`);
    return;
  }
  const findings = parseFindings(raw);
  console.log(`${findings.length} well-formed finding(s).`);
  if (findings.length === 0) return;

  const existing = JSON.parse(gh(["issue", "list", "--label", LABEL, "--state", "all", "--limit", "1000", "--json", "body"])) as {
    body: string;
  }[];
  const fresh = newFindings(findings, existing.map((issue) => issue.body));
  console.log(`${fresh.length} new; ${findings.length - fresh.length} already filed or repeated.`);

  const toFile = fresh.slice(0, MAX_NEW_ISSUES);
  if (fresh.length > toFile.length) console.log(`Filing the first ${toFile.length}; the rest wait for the next run.`);
  if (dryRun) {
    for (const finding of toFile) console.log(`[dry run] would open: ${issueTitle(finding)}`);
    return;
  }
  if (toFile.length === 0) return;

  gh(["label", "create", LABEL, "--color", "C5DEF5", "--description", "Found by the nightly Claude QA run", "--force"]);
  for (const finding of toFile) {
    const url = gh(["issue", "create", "--title", issueTitle(finding), "--label", LABEL, "--body", issueBody(finding, runUrl)]);
    console.log(`Opened ${url.trim()}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
