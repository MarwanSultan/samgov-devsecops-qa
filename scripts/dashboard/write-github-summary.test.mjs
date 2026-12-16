import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { writeGithubSummary } from "./write-github-summary.mjs";

test("writes a test and quality summary to the GitHub Actions summary file", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "samgov-summary-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const dashboardDirectory = path.join(workspace, "reports", "dashboard");
  await mkdir(dashboardDirectory, { recursive: true });
  const outputPath = path.join(workspace, "github-summary.md");
  await writeFile(
    path.join(dashboardDirectory, "dashboard.json"),
    JSON.stringify({
      build: {
        status: "FAILURE",
        url: "https://github.com/example/repo/actions/runs/12",
        branch: "main",
        commitSha: "abc123",
        targetEnvironment: "mock",
        trigger: "pull_request",
        durationMs: 1200
      },
      tests: { total: 3, passed: 2, failed: 1, skipped: 0, passRate: 66.7 },
      groups: {
        api: { status: "FAILURE", metrics: { total: 2, passed: 1, failed: 1, skipped: 0, passRate: 50 } },
        ui: { status: "SUCCESS", metrics: { total: 1, passed: 1, failed: 0, skipped: 0, passRate: 100 } }
      },
      quality: { status: "FAILURE", issues: ["1 test case(s) failed"] },
      security: {
        npmAudit: { status: "SUCCESS", vulnerabilities: { total: 0 } }
      }
    })
  );

  await writeGithubSummary({
    workspace,
    env: { GITHUB_STEP_SUMMARY: outputPath, GITHUB_ARTIFACT_URL: "https://example.test/artifact" }
  });

  const summary = await readFile(outputPath, "utf8");
  assert.match(summary, /# SAM\.gov QA results/);
  assert.match(summary, /\| API \| FAILURE \| 2 \| 1 \| 1/);
  assert.match(summary, /1 test case\\?\(s\\?\) failed/);
  assert.match(summary, /https:\/\/example\.test\/artifact/);
});
