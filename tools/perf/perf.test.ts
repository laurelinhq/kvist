import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import type { Report } from "./check.ts";

function perf(...args: ReadonlyArray<string>) {
  // Early Node 24 releases warn when Drive imports SQLite.
  const child = spawnSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", join(import.meta.dirname, "perf.ts"), ...args],
    {
      encoding: "utf8",
      timeout: 4000,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  if (child.error !== undefined) throw child.error;

  return child;
}

test.each([
  {
    args: ["--static", "--timing"],
    message: "--static cannot be combined with --timing or --results",
  },
  {
    args: ["--static", "--results", "unused.json"],
    message: "--static cannot be combined with --timing or --results",
  },
  { args: ["--repeat", "0"], message: "--repeat needs a whole number above 0" },
  { args: ["--repeat", "1.5"], message: "--repeat needs a whole number above 0" },
])("perf check rejects $args before collecting measurements", ({ args, message }) => {
  const child = perf("check", ...args);

  expect(child.status).toBe(1);
  expect(child.stderr).toBe(`perf: ${message}\n`);
  expect(child.stdout).toBe("");
});

test("check-report requires a PR report", () => {
  const child = perf("check-report");

  expect(child.status).toBe(1);
  expect(child.stderr).toBe("perf: check-report needs the PR's report\n");
});

test("check-report renders a failed check from disk with a successful reporting exit", () => {
  const dir = mkdtempSync(join(tmpdir(), "kv-perf-report-"));

  try {
    const report: Report = {
      commit: "pr-head",
      createdAt: "2026-01-01T00:00:00.000Z",
      platform: "linux",
      machine: null,
      verdicts: [
        {
          id: "query/bookmarks.get",
          kind: "query",
          status: "FAIL",
          limit: 0,
          value: 1,
          unit: "query.count",
          issue: null,
          headroom: null,
          detail: "unexpected scan",
        },
      ],
      raised: [],
      runErrors: [],
    };

    const pr = join(dir, "pr.json");
    const main = join(dir, "main.json");

    writeFileSync(pr, JSON.stringify(report));
    writeFileSync(
      main,
      JSON.stringify({
        ...report,
        commit: "main-head",
        verdicts: report.verdicts.map((verdict) => ({ ...verdict, status: "ok", value: 0 })),
      } satisfies Report),
    );

    const child = perf("check-report", pr, main);

    expect(child.status).toBe(0);
    expect(child.stderr).toBe("");
    expect(child.stdout).toContain("Measured commit: `pr-head`");
    expect(child.stdout).toContain("| query/bookmarks.get | 0 | 1 | +1 | 0 | **FAIL** |");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
