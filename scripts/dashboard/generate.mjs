import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SyntaxValidator } from "fast-xml-validator";
import { XMLParser } from "fast-xml-parser";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const assetDirectory = path.resolve(scriptDirectory, "../../dashboard");
const suiteNames = ["api", "ui"];
const stageDefinitions = [
  ["checkout", "Source checkout"],
  ["dependencies", "Dependency installation"],
  ["typescript", "TypeScript validation"],
  ["security-audit", "Security audit"],
  ["docker-build", "Docker image construction"],
  ["resolve-target", "Run target resolution"],
  ["api-tests", "API test execution"],
  ["ui-tests", "UI test execution"],
  ["dashboard-generation", "Dashboard generation"],
  ["report-publication", "Report publication"]
];
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseAttributeValue: false,
  processEntities: false
});

function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function numeric(value) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function percentage(numerator, denominator) {
  if (denominator === 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function hasElement(object, key) {
  return object !== null && typeof object === "object" && Object.hasOwn(object, key);
}

function collectCases(suite, cases) {
  for (const testCase of asArray(suite?.testcase)) {
    if (!testCase || typeof testCase !== "object") {
      throw new Error("JUnit contains a malformed testcase element");
    }

    const durationSeconds = numeric(testCase["@_time"]);
    const failed = hasElement(testCase, "failure") || hasElement(testCase, "error");
    const skipped = hasElement(testCase, "skipped");
    let status = "passed";
    if (failed) status = "failed";
    else if (skipped) status = "skipped";
    cases.push({
      name: String(testCase["@_name"] ?? "Unnamed test"),
      classname: String(testCase["@_classname"] ?? ""),
      status,
      durationMs: durationSeconds === null ? 0 : Math.max(0, durationSeconds * 1000)
    });
  }

  for (const child of asArray(suite?.testsuite)) {
    collectCases(child, cases);
  }
}

export function parseJUnit(xml) {
  if (typeof xml !== "string" || xml.trim() === "") {
    throw new Error("JUnit report is empty");
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error("JUnit reports must not contain DTD or entity declarations");
  }

  let document;
  try {
    SyntaxValidator.validate(xml);
    document = parser.parse(xml);
  } catch (error) {
    throw new Error(`JUnit XML is malformed: ${error.message}`);
  }
  const root = document.testsuites ?? document.testsuite;
  if (!root || typeof root !== "object") {
    throw new Error("JUnit report has no testsuite or testsuites root");
  }

  const cases = [];
  for (const suite of asArray(document.testsuites?.testsuite ?? document.testsuite)) {
    collectCases(suite, cases);
  }

  const counts = {
    total: cases.length,
    passed: 0,
    failed: 0,
    skipped: 0
  };
  for (const testCase of cases) counts[testCase.status] += 1;

  const rootDuration = numeric(root["@_time"]);
  const durationMs = rootDuration === null
    ? cases.reduce((total, testCase) => total + testCase.durationMs, 0)
    : Math.max(0, rootDuration * 1000);
  const executed = counts.passed + counts.failed;

  return {
    ...counts,
    executed,
    passRate: percentage(counts.passed, executed),
    failureRate: percentage(counts.failed, executed),
    durationMs,
    cases
  };
}

function emptyMetrics() {
  return {
    total: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    executed: 0,
    passRate: null,
    failureRate: null,
    durationMs: null
  };
}

function metricsForCases(cases, durationMs = null) {
  const result = emptyMetrics();
  result.total = cases.length;
  result.durationMs = durationMs;
  for (const testCase of cases) result[testCase.status] += 1;
  result.executed = result.passed + result.failed;
  result.passRate = percentage(result.passed, result.executed);
  result.failureRate = percentage(result.failed, result.executed);
  return result;
}

function suiteStatus(metrics, reportState) {
  if (reportState) return reportState;
  if (metrics.failed > 0) return "FAILURE";
  if (metrics.executed === 0) return "NO_TESTS";
  return "SUCCESS";
}

function normalizeStatus(status) {
  const normalized = String(status ?? "").toUpperCase();
  return ["SUCCESS", "FAILURE", "UNSTABLE", "ABORTED", "SKIPPED"].includes(normalized)
    ? normalized
    : "NOT_RECORDED";
}

function cleanBranch(branch) {
  if (!branch) return null;
  return String(branch).replace(/^origin\//, "");
}

function buildUrl(base, suffix) {
  if (!base) return null;
  let normalized = String(base);
  let pathSuffix = String(suffix);
  while (normalized.endsWith("/")) normalized = normalized.slice(0, -1);
  while (pathSuffix.startsWith("/")) pathSuffix = pathSuffix.slice(1);
  return `${normalized}/${pathSuffix}`;
}

async function readStageRecords(stageDirectory, warnings) {
  let files;
  try {
    files = (await readdir(stageDirectory)).filter((file) => file.endsWith(".json")).sort();
  } catch (error) {
    if (error.code !== "ENOENT") warnings.push(`Stage records could not be read: ${error.message}`);
    files = [];
  }

  const parsedRecords = await Promise.all(files.map(async (file) => {
    try {
      const record = JSON.parse(await readFile(path.join(stageDirectory, file), "utf8"));
      if (!record.id || !record.name) throw new Error("record must include id and name");
      return [record.id, {
        id: record.id,
        name: record.name,
        status: normalizeStatus(record.status),
        durationMs: numeric(record.durationMs),
        startedAt: record.startedAt ?? null,
        completedAt: record.completedAt ?? null
      }];
    } catch (error) {
      warnings.push(`Stage record ${file} is invalid: ${error.message}`);
      return null;
    }
  }));
  const records = new Map(parsedRecords.filter(Boolean));

  return stageDefinitions.map(([id, name]) => records.get(id) ?? {
    id,
    name,
    status: "NOT_RECORDED",
    durationMs: null,
    startedAt: null,
    completedAt: null
  });
}

function parseAudit(auditJson, stageStatus) {
  if (!auditJson) {
    return {
      status: stageStatus === "NOT_RECORDED" ? "NOT_RECORDED" : "REPORT_MISSING",
      source: "npm audit --audit-level=high",
      threshold: "high",
      vulnerabilities: null,
      error: null
    };
  }

  const reportedError = auditJson.error?.summary ?? auditJson.error?.message ?? null;
  const vulnerabilities = auditJson.metadata?.vulnerabilities;
  const validCounts = vulnerabilities &&
    ["info", "low", "moderate", "high", "critical", "total"]
      .every((key) => Number.isFinite(Number(vulnerabilities[key] ?? 0)));

  return {
    status: reportedError ? "ERROR" : stageStatus,
    source: "npm audit --audit-level=high",
    threshold: "high",
    vulnerabilities: validCounts
      ? Object.fromEntries(
          ["info", "low", "moderate", "high", "critical", "total"]
            .map((key) => [key, Number(vulnerabilities[key] ?? 0)])
        )
      : null,
    error: reportedError
  };
}

function readHistoricalPoint(document) {
  if (!document?.build || !document?.tests) return null;
  const number = numeric(document.build.number);
  if (number === null) return null;
  return {
    number: Math.trunc(number),
    status: normalizeStatus(document.build.status),
    durationMs: numeric(document.build.durationMs),
    total: numeric(document.tests.total) ?? 0,
    passed: numeric(document.tests.passed) ?? 0,
    failed: numeric(document.tests.failed) ?? 0,
    skipped: numeric(document.tests.skipped) ?? 0,
    passRate: numeric(document.tests.passRate)
  };
}

async function findJsonFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return findJsonFiles(entryPath);
    if (entry.isFile() && entry.name.endsWith(".json")) return [entryPath];
    return [];
  }));
  return nested.flat().sort((left, right) => left.localeCompare(right));
}

async function readHistory(historyDirectory, warnings) {
  let files;
  try {
    files = await findJsonFiles(historyDirectory);
  } catch (error) {
    warnings.push(`History could not be read: ${error.message}`);
    return [];
  }

  const historyResults = await Promise.all(files.map(async (file) => {
    try {
      const document = JSON.parse(await readFile(file, "utf8"));
      const point = readHistoricalPoint(document);
      if (point) return point;
      warnings.push(`Historical dashboard ${path.basename(file)} has no usable build metrics`);
    } catch (error) {
      warnings.push(`Historical dashboard ${path.basename(file)} is invalid: ${error.message}`);
    }
    return null;
  }));

  return historyResults.filter(Boolean);
}

function readBuildMetadata(env) {
  const number = numeric(env.BUILD_NUMBER);
  return {
    number: number === null ? null : Math.trunc(number),
    status: normalizeStatus(env.DASHBOARD_BUILD_STATUS ?? env.BUILD_RESULT),
    durationMs: numeric(env.DASHBOARD_BUILD_DURATION_MS),
    timestamp: env.DASHBOARD_BUILD_TIMESTAMP || null,
    branch: cleanBranch(env.BRANCH_NAME || env.GIT_BRANCH),
    commitSha: env.GIT_COMMIT || null,
    trigger: env.DASHBOARD_TRIGGER || null,
    targetEnvironment: env.RESOLVED_TARGET_ENV || env.SAM_ENV || null,
    testSuite: env.RESOLVED_TEST_SUITE || null,
    url: env.BUILD_URL || null
  };
}

function buildTrends(history, current) {
  const points = [...history.filter((point) => point.number !== current.number), current]
    .filter((point) => point.number !== null)
    .sort((left, right) => left.number - right.number);
  const recent = points.slice(-10);
  const successWindow = [];

  const successRate = recent.map((point) => {
    if (["SUCCESS", "FAILURE", "UNSTABLE"].includes(point.status)) {
      successWindow.push(point.status === "SUCCESS" ? 1 : 0);
    }
    const window = successWindow.slice(-10);
    const value = window.length ? percentage(window.reduce((sum, item) => sum + item, 0), window.length) : null;
    return { buildNumber: point.number, value };
  });

  return {
    successRate,
    testPassRate: recent.map((point) => ({ buildNumber: point.number, value: point.passRate })),
    testFailures: recent.map((point) => ({ buildNumber: point.number, value: point.failed })),
    buildDuration: recent.map((point) => ({ buildNumber: point.number, value: point.durationMs }))
  };
}

function aggregateMetrics(groups) {
  const result = emptyMetrics();
  result.durationMs = 0;
  for (const group of Object.values(groups)) {
    if (!group.expected || !group.metrics) continue;
    for (const key of ["total", "passed", "failed", "skipped", "executed"]) {
      result[key] += group.metrics[key] ?? 0;
    }
    if (group.metrics.durationMs !== null) result.durationMs += group.metrics.durationMs;
  }
  result.durationMs = result.total === 0 ? null : result.durationMs;
  result.passRate = percentage(result.passed, result.executed);
  result.failureRate = percentage(result.failed, result.executed);
  return result;
}

function classifyLocalCase(testCase) {
  const source = `${testCase.classname} ${testCase.name}`.toLowerCase();
  if (/(^|\s|\/)api([/.\s]|$)/.test(source)) return "api";
  if (/(^|\s|\/)ui([/.\s]|$)/.test(source)) return "ui";
  return null;
}

async function reportForSuite({ suite, suffix, reportsDirectory, strict, validationErrors, fallbackReport }) {
  const reportPath = path.join(reportsDirectory, `${suite}-${suffix}-junit.xml`);
  try {
    const xml = await readFile(reportPath, "utf8");
    const parsed = parseJUnit(xml);
    return { parsed, path: path.relative(process.cwd(), reportPath), state: null };
  } catch (error) {
    if (error.code !== "ENOENT") {
      validationErrors.push(`${suite.toUpperCase()} JUnit report is invalid: ${error.message}`);
      return { parsed: null, path: path.relative(process.cwd(), reportPath), state: "INVALID_REPORT" };
    }
    if (!strict && fallbackReport) {
      const cases = fallbackReport.cases.filter((testCase) => classifyLocalCase(testCase) === suite);
      if (cases.length) {
        return {
          parsed: {
            ...metricsForCases(cases, cases.reduce((total, testCase) => total + testCase.durationMs, 0)),
            cases
          },
          path: path.relative(process.cwd(), fallbackReport.path),
          state: null
        };
      }
    }
    if (strict) validationErrors.push(`${suite.toUpperCase()} JUnit report is missing`);
    return { parsed: null, path: path.relative(process.cwd(), reportPath), state: "MISSING_REPORT" };
  }
}

async function loadFallbackReport(reportsDirectory, env, strict, warnings) {
  if (strict) return null;
  const suffix = env.REPORT_SUFFIX || "local";
  const reportPath = path.join(reportsDirectory, `${suffix}-junit.xml`);
  try {
    return { ...parseJUnit(await readFile(reportPath, "utf8")), path: reportPath };
  } catch (error) {
    if (error.code !== "ENOENT") warnings.push(`Local JUnit report could not be parsed: ${error.message}`);
    return null;
  }
}

function expectedSuitesFor(env, fallbackReport, validationErrors) {
  let expected;
  if (env.DASHBOARD_EXPECTED_SUITES !== undefined) {
    expected = env.DASHBOARD_EXPECTED_SUITES.split(",").map((suite) => suite.trim()).filter(Boolean);
  } else if (fallbackReport) {
    expected = suiteNames.filter((suite) =>
      fallbackReport.cases.some((testCase) => classifyLocalCase(testCase) === suite)
    );
  } else {
    expected = [...suiteNames];
  }

  expected
    .filter((suite) => !suiteNames.includes(suite))
    .forEach((suite) => validationErrors.push(`Unsupported expected test suite: ${suite}`));
  return expected;
}

async function summarizeSuite(suite, expected, options) {
  if (!expected) return [suite, { expected: false, status: "NOT_RUN", reportPath: null, metrics: null }];
  const report = await reportForSuite({ suite, ...options });
  if (report.parsed?.executed === 0) {
    report.state = "NO_TESTS";
    options.validationErrors.push(`${suite.toUpperCase()} JUnit report contains no executed test cases`);
  }

  const metrics = report.parsed
    ? {
        total: report.parsed.total,
        passed: report.parsed.passed,
        failed: report.parsed.failed,
        skipped: report.parsed.skipped,
        executed: report.parsed.executed,
        passRate: report.parsed.passRate,
        failureRate: report.parsed.failureRate,
        durationMs: report.parsed.durationMs
      }
    : null;

  return [suite, {
    expected: true,
    status: suiteStatus(metrics ?? emptyMetrics(), report.state),
    reportPath: report.path,
    metrics
  }];
}

async function readAuditJson(auditPath, strict, validationErrors) {
  try {
    return JSON.parse(await readFile(auditPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      if (strict) validationErrors.push("npm audit JSON report is missing");
    } else {
      validationErrors.push(`npm audit JSON report is invalid: ${error.message}`);
    }
    return null;
  }
}

function evaluateQuality({ validationErrors, tests, strict, typecheckStatus, securityAudit, stages, build }) {
  const issues = [...validationErrors];
  if (tests.failed > 0) issues.push(`${tests.failed} test case(s) failed`);
  if (strict && typecheckStatus !== "SUCCESS") {
    issues.push(`TypeScript validation status is ${typecheckStatus}`);
  }
  if (strict && securityAudit.status !== "SUCCESS") {
    issues.push(`npm audit status is ${securityAudit.status}`);
  }

  const stageFailure = stages.some((stage) => stage.status === "FAILURE");
  const stageUnstable = stages.some((stage) => stage.status === "UNSTABLE");
  if ((issues.length > 0 || stageFailure) && build.status !== "ABORTED") build.status = "FAILURE";
  else if (stageUnstable && build.status === "SUCCESS") build.status = "UNSTABLE";

  let status = "NOT_RECORDED";
  if (issues.length > 0 || stageFailure) status = "FAILURE";
  else if (typecheckStatus === "SUCCESS" && securityAudit.status === "SUCCESS") status = "SUCCESS";
  else if (stageUnstable) status = "UNSTABLE";
  return { status, issues };
}

function reportLinksFor(groups, build) {
  return {
    jenkinsBuild: build.url,
    jenkinsTests: buildUrl(build.url, "testReport/"),
    allure: buildUrl(build.url, "allure/"),
    apiPlaywright: groups.api.expected && build.number !== null
      ? buildUrl(build.url, `artifact/playwright-report/api-${build.number}/index.html`)
      : null,
    uiPlaywright: groups.ui.expected && build.number !== null
      ? buildUrl(build.url, `artifact/playwright-report/ui-${build.number}/index.html`)
      : null
  };
}

export async function buildDashboardData({
  workspace = process.cwd(),
  env = process.env,
  strict = env.DASHBOARD_STRICT === "true"
} = {}) {
  const reportsDirectory = path.resolve(workspace, env.DASHBOARD_REPORTS_DIR || "reports");
  const outputDirectory = path.resolve(workspace, env.DASHBOARD_OUTPUT_DIR || "reports/dashboard");
  const validationErrors = [];
  const warnings = [];
  const suffix = String(env.BUILD_NUMBER || env.REPORT_SUFFIX || "local");
  const fallbackReport = await loadFallbackReport(reportsDirectory, env, strict, warnings);
  const expectedSuites = expectedSuitesFor(env, fallbackReport, validationErrors);
  const suiteOptions = { suffix, reportsDirectory, strict, validationErrors, fallbackReport };
  const [groupEntries, stages, history, auditJson] = await Promise.all([
    Promise.all(suiteNames.map((suite) =>
      summarizeSuite(suite, expectedSuites.includes(suite), suiteOptions)
    )),
    readStageRecords(path.join(outputDirectory, "stages"), warnings),
    readHistory(path.resolve(
      workspace,
      env.DASHBOARD_HISTORY_DIR || path.join("reports", "dashboard", "history")
    ), warnings),
    readAuditJson(path.join(outputDirectory, "npm-audit.json"), strict, validationErrors)
  ]);
  const groups = Object.fromEntries(groupEntries);
  const tests = aggregateMetrics(groups);
  const stageMap = new Map(stages.map((stage) => [stage.id, stage]));
  const securityAudit = parseAudit(
    auditJson,
    stageMap.get("security-audit")?.status ?? "NOT_RECORDED"
  );
  const typecheckStatus = stageMap.get("typescript")?.status ?? "NOT_RECORDED";
  const build = readBuildMetadata(env);
  const quality = evaluateQuality({
    validationErrors,
    tests,
    strict,
    typecheckStatus,
    securityAudit,
    stages,
    build
  });
  const priorHistory = history.filter((point) => point.number !== build.number);
  const currentPoint = {
    number: build.number,
    status: build.status,
    durationMs: build.durationMs,
    total: tests.total,
    passed: tests.passed,
    failed: tests.failed,
    skipped: tests.skipped,
    passRate: tests.passRate
  };

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    build,
    tests,
    groups,
    stages,
    security: {
      typecheck: { status: typecheckStatus },
      npmAudit: securityAudit,
      sast: { status: "NOT_CONFIGURED" },
      dast: { status: "NOT_CONFIGURED" }
    },
    quality,
    validation: {
      valid: validationErrors.length === 0,
      errors: validationErrors
    },
    history: {
      available: priorHistory.length > 0,
      builds: priorHistory,
      trends: buildTrends(priorHistory, currentPoint)
    },
    links: reportLinksFor(groups, build),
    warnings
  };
}

export async function generateDashboard(options = {}) {
  const workspace = path.resolve(options.workspace ?? process.cwd());
  const env = options.env ?? process.env;
  const outputDirectory = path.resolve(workspace, env.DASHBOARD_OUTPUT_DIR || "reports/dashboard");
  const data = await buildDashboardData({ ...options, workspace, env });

  await mkdir(outputDirectory, { recursive: true });
  await Promise.all(
    ["index.html", "dashboard.css", "dashboard.js"].map((asset) =>
      copyFile(path.join(assetDirectory, asset), path.join(outputDirectory, asset))
    )
  );
  await writeFile(
    path.join(outputDirectory, "dashboard.json"),
    `${JSON.stringify(data, null, 2)}\n`,
    "utf8"
  );

  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const data = await generateDashboard();
  if (!data.validation.valid) {
    console.error(`Dashboard validation failed: ${data.validation.errors.join("; ")}`);
    process.exitCode = 1;
  }
}
