import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import type { FullConfig } from "@playwright/test";

function reportSuffix(): string {
  return (process.env.REPORT_SUFFIX || "local").replace(/[^a-zA-Z0-9._-]/g, "_");
}

export default async function globalSetup(_config: FullConfig): Promise<void> {
  const suffix = reportSuffix();
  const directories = [
    path.join("allure-results", suffix),
    path.join("playwright-report", suffix),
    path.join("test-results", suffix),
    "reports"
  ];
  await Promise.all(directories.map((directory) => mkdir(directory, { recursive: true })));
  await Promise.all([
    rm(path.join("allure-results", suffix), { recursive: true, force: true }),
    rm(path.join("playwright-report", suffix), { recursive: true, force: true }),
    rm(path.join("test-results", suffix), { recursive: true, force: true }),
    rm(path.join("reports", `${suffix}-junit.xml`), { force: true })
  ]);
  await Promise.all(directories.map((directory) => mkdir(directory, { recursive: true })));
}
