import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(__dirname, "../../scripts/backup-db.ps1");
const URL = "postgresql://owner:p%40ss%3Aword@ep-test.example.test:6543/neondb?sslmode=require&channel_binding=require";

// Stands in for pg_dump: records what it was given and writes the requested file.
const STUB = `
$target = $args[[array]::IndexOf($args, '--file') + 1]
@{ args = $args; host = $env:PGHOST; port = $env:PGPORT; user = $env:PGUSER; password = $env:PGPASSWORD
   database = $env:PGDATABASE; sslmode = $env:PGSSLMODE; binding = $env:PGCHANNELBINDING } |
  ConvertTo-Json | Set-Content -Path (Join-Path $PSScriptRoot 'seen.json')
Set-Content -Path $target -Value 'dump'
exit [int]$env:STUB_EXIT
`;

describe.skipIf(process.platform !== "win32")("database backup script", { timeout: 60_000 }, () => {
  let root: string;
  let backups: string;
  let stub: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "trchr-backup-"));
    backups = join(root, "backups");
    stub = join(root, "pg_dump.ps1");
    writeFileSync(stub, STUB);
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const run = (options: { url?: string; dir?: string; exit?: number } = {}) =>
    spawnSync(
      "powershell",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", SCRIPT, "-BackupDir", options.dir ?? backups, "-PgDump", stub],
      {
        encoding: "utf8",
        env: { ...process.env, BACKUP_DATABASE_URL: options.url ?? URL, STUB_EXIT: String(options.exit ?? 0) },
      },
    );
  const files = () => (existsSync(backups) ? readdirSync(backups).sort() : []);

  it("saves a dump and keeps the password off the command line and out of the output", () => {
    const result = run();

    expect(result.status).toBe(0);
    expect(files()).toEqual([expect.stringMatching(/^trchr-\d{8}-\d{6}\.dump$/)]);
    const seen = JSON.parse(readFileSync(join(root, "seen.json"), "utf8").replace(/^﻿/, ""));
    expect(seen).toMatchObject({
      host: "ep-test.example.test",
      port: "6543",
      user: "owner",
      password: "p@ss:word",
      database: "neondb",
      sslmode: "require",
      binding: "require",
    });
    expect(JSON.stringify(seen.args)).not.toContain("p@ss");
    expect(result.stdout + result.stderr).not.toMatch(/p@ss|p%40ss/);
  });

  it("keeps the newest four dumps and leaves other files alone", () => {
    expect(run().status).toBe(0);
    for (const day of ["01", "02", "03", "04", "05"]) writeFileSync(join(backups, `trchr-202001${day}-000000.dump`), "old");
    writeFileSync(join(backups, "notes.txt"), "mine");
    writeFileSync(join(backups, "trchr-manual.dump"), "mine");

    expect(run().status).toBe(0);

    const dumps = files().filter((name) => /^trchr-\d{8}-\d{6}\.dump$/.test(name));
    expect(dumps).toHaveLength(4);
    expect(dumps).not.toContain("trchr-20200101-000000.dump");
    expect(files()).toEqual(expect.arrayContaining(["notes.txt", "trchr-manual.dump"]));
  });

  it("leaves no partial file and deletes nothing when the dump fails", () => {
    expect(run().status).toBe(0);
    for (const day of ["01", "02", "03", "04", "05"]) writeFileSync(join(backups, `trchr-202001${day}-000000.dump`), "old");
    const before = files();

    expect(run({ exit: 1 }).status).not.toBe(0);
    expect(files()).toEqual(before);
  });

  it("refuses to write inside the repository", () => {
    const inside = resolve(__dirname, "../../backups-should-not-exist");
    expect(run({ dir: inside }).status).not.toBe(0);
    expect(existsSync(inside)).toBe(false);
  });

  it.each([
    ["a missing URL", ""],
    ["something that is not a database URL", "not a url"],
    ["a pooled URL", "postgresql://owner:secret@ep-test-pooler.example.test/neondb"],
  ])("refuses %s", (_name, url) => {
    const result = run({ url });
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).not.toContain("secret");
    expect(files()).toEqual([]);
  });
});
