import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function markdownCell(value) {
  return String(value ?? "Not available").replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

function suiteRow(name, group) {
  const metrics = group.metrics ?? {};
  return `| ${name} | ${markdownCell(group.status)} | ${metrics.total ?? 0} | ${metrics.passed ?? 0} | ${metrics.failed ?? 0} | ${metrics.skipped ?? 0} | ${metrics.passRate ?? "—"}% |`;
}

export function formatGithubSummary(data, artifactUrl = null) {
  const runUrl = data.build.url;
  const reportUrl = artifactUrl || runUrl;
  const rows = [
    "# SAM.gov QA results",
    "",
    `**Build:** ${markdownCell(data.build.status)} · **Quality:** ${markdownCell(data.quality.status)}`,
    `**Run:** ${runUrl ? `[View workflow run](${runUrl})` : "Not available"} · **Branch:** ${markdownCell(data.build.branch)} · **Commit:** ${markdownCell(data.build.commitSha)}`,
    `**Target:** ${markdownCell(data.build.targetEnvironment)} · **Trigger:** ${markdownCell(data.build.trigger)}`,
    "",
    "| Suite | Status | Total | Passed | Failed | Skipped | Pass rate |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    `| Overall | ${markdownCell(data.build.status)} | ${data.tests.total} | ${data.tests.passed} | ${data.tests.failed} | ${data.tests.skipped} | ${data.tests.passRate ?? "—"}% |`,
    suiteRow("API", data.groups.api),
    suiteRow("UI", data.groups.ui),
    "",
    `**Duration:** ${data.build.durationMs ?? "Not available"} ms`,
    `**npm audit:** ${markdownCell(data.security.npmAudit.status)} · ${data.security.npmAudit.vulnerabilities?.total ?? "Counts unavailable"} vulnerabilities`,
    `**Reports:** ${reportUrl ? `[Download reports and dashboard](${reportUrl})` : "See workflow artifacts"}`,
    ""
  ];

  if (data.quality.issues.length) {
    rows.push("## Quality issues", "", ...data.quality.issues.map((issue) => `- ${markdownCell(issue)}`), "");
  }

  return `${rows.join("\n")}\n`;
}

export async function writeGithubSummary({
  workspace = process.cwd(),
  env = process.env
} = {}) {
  if (!env.GITHUB_STEP_SUMMARY) throw new Error("GITHUB_STEP_SUMMARY is required");
  const dashboardPath = path.resolve(
    workspace,
    env.DASHBOARD_JSON_PATH || path.join("reports", "dashboard", "dashboard.json")
  );
  const data = JSON.parse(await readFile(dashboardPath, "utf8"));
  const summary = formatGithubSummary(data, env.GITHUB_ARTIFACT_URL);
  await appendFile(env.GITHUB_STEP_SUMMARY, summary, "utf8");
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await writeGithubSummary();
}
