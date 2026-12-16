import { defineConfig } from "@playwright/test";
import { loadEnvironmentConfig } from "./config/environments";

const environment = loadEnvironmentConfig();
const suffix = (process.env.REPORT_SUFFIX || "local").replace(/[^a-zA-Z0-9._-]/g, "_");
const mockServerIsExternal = process.env.MOCK_SERVER_EXTERNAL === "true";
const testTags = process.env.TEST_TAGS?.trim();

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./global-setup.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 7_500 },
  outputDir: `test-results/${suffix}`,
  ...(testTags ? { grep: new RegExp(testTags) } : {}),
  reporter: [
    ["list"],
    ["junit", { outputFile: `reports/${suffix}-junit.xml` }],
    ["html", { outputFolder: `playwright-report/${suffix}`, open: "never" }],
    ["allure-playwright", { resultsDir: `allure-results/${suffix}`, detail: true, suiteTitle: false }]
  ],
  use: {
    baseURL: environment.uiBaseUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 10_000
  },
  ...(process.env.CI ? { workers: 1 } : {}),
  ...(environment.isMock && !mockServerIsExternal
    ? {
        webServer: {
          command: "npm run mock:server",
          url: "http://127.0.0.1:4010/health",
          reuseExistingServer: !process.env.CI,
          timeout: 30_000
        }
      }
    : {})
});
