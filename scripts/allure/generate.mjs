import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

function resultDirectories(value) {
  if (value) return value.split(",").map((item) => item.trim()).filter(Boolean);
  const suffix = process.env.REPORT_SUFFIX || "local";
  return [`allure-results/${suffix}`];
}

function hasResultFiles(directory) {
  if (!existsSync(directory)) return false;
  return readdirSync(directory).some((file) => file.endsWith("-result.json"));
}

const directories = resultDirectories(process.env.ALLURE_RESULTS_DIRS);
const missing = directories.filter((directory) => !hasResultFiles(directory));
if (missing.length) {
  console.error(`Allure result directories are missing or empty: ${missing.join(", ")}`);
  process.exitCode = 2;
} else {
  const suffix = process.env.REPORT_SUFFIX || "local";
  const output = process.env.ALLURE_REPORT_DIR || `allure-report/${suffix}`;
  const executable = process.platform === "win32"
    ? path.resolve("node_modules/.bin/allure.cmd")
    : path.resolve("node_modules/.bin/allure");
  const args = [
    "generate",
    "--config",
    "allurerc.mjs",
    "--clean",
    "--output",
    output,
    ...directories
  ];
  const result = spawnSync(executable, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
