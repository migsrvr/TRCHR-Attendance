import { describe, expect, it } from "vitest";

import {
  fingerprint,
  fingerprintMarker,
  issueBody,
  issueTitle,
  newFindings,
  parseFindings,
  type Finding,
} from "../../scripts/qa/file-qa-issues";

const finding: Finding = {
  title: "Reset link email shows setup wording",
  severity: "medium",
  area: "HR interns",
  steps: ["Open an intern", "Send password reset link"],
  expected: "Reset wording",
  actual: "Setup wording",
};

describe("nightly QA issue filing", () => {
  it("keeps only well-formed findings, from a list or a { findings } object", () => {
    expect(parseFindings([finding, { title: "no severity", actual: "x" }, "junk", null])).toHaveLength(1);
    expect(parseFindings({ findings: [{ ...finding, severity: "HIGH" }] })[0]?.severity).toBe("high");
    expect(parseFindings({ nothing: true })).toEqual([]);
  });

  it("gives the same fingerprint when only case, ids or numbers change", () => {
    const again = { ...finding, title: "reset link email shows SETUP wording (3f2a9c1d77) #2" };
    expect(fingerprint(again)).toBe(fingerprint(finding));
    expect(fingerprint({ ...finding, area: "Intern scan" })).not.toBe(fingerprint(finding));
  });

  it("skips findings already filed and repeats within a run, most severe first", () => {
    const high: Finding = { ...finding, title: "Sign-in page crashes", severity: "high" };
    const filed = `Some body\n${fingerprintMarker(fingerprint(finding))}`;
    expect(newFindings([finding, high, { ...high }], [filed])).toEqual([high]);
    expect(newFindings([finding, high], []).map((f) => f.severity)).toEqual(["high", "medium"]);
  });

  it("writes a body with the fingerprint and no live @mentions", () => {
    const body = issueBody({ ...finding, actual: "ping @someone" }, "https://example.test/run/1");
    expect(body).toContain(fingerprintMarker(fingerprint(finding)));
    expect(body).not.toMatch(/@someone/);
    expect(issueTitle(finding)).toBe("[QA medium] Reset link email shows setup wording");
  });
});
