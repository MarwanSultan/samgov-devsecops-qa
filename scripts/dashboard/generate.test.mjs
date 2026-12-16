import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildDashboardData, generateDashboard, parseJUnit } from "./generate.mjs";

function junit(testcases, duration = "1.25") {
  return `<testsuites tests="${testcases.length}" time="${duration}"><testsuite name="suite" tests="${testcases.length}">${testcases.join("")}</testsuite></testsuites>`;
}

function testcase(name, classname, result = "", duration = "0.5") {
  return `<testcase name="${name}" classname="${classname}" time="${duration}">${result}</testcase>`;
}

async function workspace(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "samgov-dashboard-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, "reports", "dashboard", "stages"), { recursive: true });
  return directory;
}

async function writeAudit(directory) {
  await writeFile(
    path.join(directory, "reports", "dashboard", "npm-audit.json"),
    JSON.stringify({
      metadata: {
        vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 }
      }
    })
  );
}

async function writeStage(directory, id, status) {
  const record = { id, name: id, status, durationMs: 125, startedAt: null, completedAt: null };
  await writeFile(
    path.join(directory, "reports", "dashboard", "stages", `${id}.json`),
    JSON.stringify(record)
  );
}

function environment(directory, overrides = {}) {
  return {
    workspace: directory,
    env: {
      BUILD_NUMBER: "42",
      BUILD_URL: "https://github.com/MarwanSultan/samgov-devsecops-qa/actions/runs/42",
      DASHBOARD_BUILD_STATUS: "SUCCESS",
      DASHBOARD_BUILD_TIMESTAMP: "2026-12-16T21:00:00.000Z",
      DASHBOARD_BUILD_DURATION_MS: "12000",
      DASHBOARD_EXPECTED_SUITES: "api,ui",
      DASHBOARD_STRICT: "true",
      BRANCH_NAME: "main",
      GIT_COMMIT: "abc123",
      RESOLVED_TARGET_ENV: "mock",
      RESOLVED_TEST_SUITE: "regression",
      ...overrides
    }
  };
}

test("parses JUnit outcomes, skipped cases, and duration", () => {
  const parsed = parseJUnit(junit([
    testcase("passed", "api/positive.spec.ts"),
    testcase("failed", "api/negative.spec.ts", '<failure message="assertion failed">details</failure>'),
    testcase("skipped", "ui/search.spec.ts", "<skipped/>")
  ]));

  assert.deepEqual(
    { total: parsed.total, passed: parsed.passed, failed: parsed.failed, skipped: parsed.skipped },
    { total: 3, passed: 1, failed: 1, skipped: 1 }
  );
  assert.equal(parsed.passRate, 50);
  assert.equal(parsed.failureRate, 50);
  assert.equal(parsed.durationMs, 1250);
});

test("aggregates API and UI JUnit into separate groups and an overall summary", async (t) => {
  const directory = await workspace(t);
  await mkdir(path.join(directory, "reports"), { recursive: true });
  await writeFile(
    path.join(directory, "reports", "api-42-junit.xml"),
    junit([
      testcase("API failure", "api/negative.spec.ts", "<failure/>"),
      testcase("API skipped", "api/positive.spec.ts", "<skipped/>")
    ])
  );
  await writeFile(
    path.join(directory, "reports", "ui-42-junit.xml"),
    junit([testcase("UI pass", "ui/search-portal.spec.ts")])
  );
  await writeAudit(directory);
  await writeStage(directory, "typescript", "SUCCESS");
  await writeStage(directory, "security-audit", "SUCCESS");

  const data = await buildDashboardData(environment(directory));

  assert.equal(data.tests.total, 3);
  assert.equal(data.tests.passed, 1);
  assert.equal(data.tests.failed, 1);
  assert.equal(data.tests.skipped, 1);
  assert.equal(data.tests.passRate, 50);
  assert.equal(data.groups.api.metrics.failed, 1);
  assert.equal(data.groups.ui.metrics.passed, 1);
  assert.equal(data.build.status, "FAILURE");
  assert.equal(data.security.npmAudit.vulnerabilities.total, 0);
  assert.equal(data.links.githubRun, "https://github.com/MarwanSultan/samgov-devsecops-qa/actions/runs/42");
  assert.equal(data.links.reportArtifacts, data.links.githubRun);
  assert.equal(
    data.stages.find((stage) => stage.id === "report-publication")?.status,
    "NOT_RECORDED"
  );
});

test("missing and malformed expected JUnit reports fail validation, not silently pass", async (t) => {
  const directory = await workspace(t);
  await writeAudit(directory);
  await writeFile(
    path.join(directory, "reports", "ui-42-junit.xml"),
    "<testsuites><testsuite><testcase"
  );

  const missing = await generateDashboard(environment(directory));
  assert.equal(missing.validation.valid, false);
  assert.equal(missing.build.status, "FAILURE");
  assert.ok(missing.validation.errors.some((issue) => issue.includes("API JUnit report is missing")));
  assert.ok(missing.validation.errors.some((issue) => issue.includes("UI JUnit report is invalid")));
  assert.ok(await readFile(path.join(directory, "reports", "dashboard", "index.html"), "utf8"));
  assert.ok(await readFile(path.join(directory, "reports", "dashboard", "dashboard.json"), "utf8"));
});

test("a missing strict-mode audit report is a validation failure", async (t) => {
  const directory = await workspace(t);
  await mkdir(path.join(directory, "reports"), { recursive: true });
  for (const suite of ["api", "ui"]) {
    await writeFile(
      path.join(directory, "reports", `${suite}-42-junit.xml`),
      junit([testcase(`${suite} pass`, `${suite}/test.spec.ts`)])
    );
  }
  await writeStage(directory, "typescript", "SUCCESS");
  await writeStage(directory, "security-audit", "SUCCESS");

  const data = await buildDashboardData(environment(directory));

  assert.equal(data.validation.valid, false);
  assert.equal(data.build.status, "FAILURE");
  assert.equal(data.security.npmAudit.status, "REPORT_MISSING");
  assert.ok(data.validation.errors.includes("npm audit JSON report is missing"));
});

test("uses archived history when present and reports when it is unavailable", async (t) => {
  const directory = await workspace(t);
  await mkdir(path.join(directory, "reports"), { recursive: true });
  await writeFile(
    path.join(directory, "reports", "api-42-junit.xml"),
    junit([testcase("API pass", "api/positive.spec.ts")])
  );
  await writeFile(
    path.join(directory, "reports", "ui-42-junit.xml"),
    junit([testcase("UI pass", "ui/search-portal.spec.ts")])
  );
  await writeAudit(directory);
  await writeStage(directory, "typescript", "SUCCESS");
  await writeStage(directory, "security-audit", "SUCCESS");
  await mkdir(path.join(directory, "reports", "dashboard", "history", "41"), { recursive: true });
  await writeFile(
    path.join(directory, "reports", "dashboard", "history", "41", "dashboard.json"),
    JSON.stringify({
      build: { number: 41, status: "SUCCESS", durationMs: 15000 },
      tests: { total: 4, passed: 4, failed: 0, skipped: 0, passRate: 100 }
    })
  );

  const data = await buildDashboardData(environment(directory));
  assert.equal(data.history.available, true);
  assert.equal(data.history.builds.length, 1);
  assert.equal(data.history.trends.successRate.at(-1).value, 100);
  assert.equal(data.history.trends.testPassRate.at(-1).value, 100);
});
