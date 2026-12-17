import { appendFile, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

function resultDirectories() {
  const value = process.env.ALLURE_RESULTS_DIRS;
  if (value) return value.split(",").map((item) => item.trim()).filter(Boolean);
  return [`allure-results/${process.env.REPORT_SUFFIX || "local"}`];
}

async function resultFiles(directory) {
  try {
    return (await readdir(directory))
      .filter((file) => file.endsWith("-result.json"))
      .map((file) => path.join(directory, file));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function collect() {
  const files = (await Promise.all(resultDirectories().map(resultFiles))).flat();
  const tests = await Promise.all(files.map(async (file) => JSON.parse(await readFile(file, "utf8"))));
  const counts = { passed: 0, failed: 0, broken: 0, skipped: 0, unknown: 0 };
  const api = { passed: 0, failed: 0, broken: 0, skipped: 0, unknown: 0 };
  const ui = { passed: 0, failed: 0, broken: 0, skipped: 0, unknown: 0 };

  for (const test of tests) {
    const status = Object.hasOwn(counts, test.status) ? test.status : "unknown";
    counts[status] += 1;
    const labels = new Map((test.labels ?? []).map((label) => [label.name, label.value]));
    const group = labels.get("test_type") === "api" ? api : labels.get("test_type") === "ui" ? ui : null;
    if (group) group[status] += 1;
  }

  const executed = counts.passed + counts.failed + counts.broken;
  return {
    total: tests.length,
    counts,
    api,
    ui,
    passRate: executed ? Math.round((counts.passed / executed) * 1000) / 10 : null
  };
}

function row(label, value) {
  return `| ${label} | ${value} |`;
}

export async function writeAllureSummary({
  summaryPath = process.env.GITHUB_STEP_SUMMARY,
  directories = resultDirectories()
} = {}) {
  const original = process.env.ALLURE_RESULTS_DIRS;
  process.env.ALLURE_RESULTS_DIRS = directories.join(",");
  const summary = await collect();
  if (original === undefined) delete process.env.ALLURE_RESULTS_DIRS;
  else process.env.ALLURE_RESULTS_DIRS = original;

  const markdown = [
    "## Allure Report 3 execution summary",
    "",
    "| Metric | Result |",
    "|---|---:|",
    row("Total tests", summary.total),
    row("Passed", summary.counts.passed),
    row("Failed", summary.counts.failed),
    row("Broken", summary.counts.broken),
    row("Skipped", summary.counts.skipped),
    row("Unknown", summary.counts.unknown),
    row("Pass rate", summary.passRate === null ? "N/A" : `${summary.passRate}%`),
    row("API passed", summary.api.passed),
    row("UI passed", summary.ui.passed),
    "",
    "The detailed report is available in the Allure Report 3 artifact.",
    ""
  ].join("\n");

  if (summaryPath) await appendFile(summaryPath, markdown, "utf8");
  else console.log(markdown);
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await writeAllureSummary();
}
