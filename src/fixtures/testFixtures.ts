import { randomUUID } from "node:crypto";
import { test as base, type APIRequestContext, type Page } from "@playwright/test";
import type { SamEnvironmentConfig } from "../../config/environments";
import { loadEnvironmentConfig } from "../../config/environments";
import { testData as sharedTestData } from "../../config/test-data";
import { SamApiClient } from "../clients/samApiClient";
import { configureAllureTest, recordFailureClassification } from "../reporting/allure";
import { redactText } from "../utils/logger";

interface Fixtures {
  apiClient: SamApiClient;
  testData: typeof sharedTestData;
  envConfig: SamEnvironmentConfig;
  correlationId: string;
}

const consoleErrors = new WeakMap<Page, string[]>();

export const test = base.extend<Fixtures>({
  envConfig: async ({}, use, testInfo) => {
    const environment = loadEnvironmentConfig();
    await configureAllureTest(testInfo, environment);
    await use(environment);
  },
  testData: async ({}, use) => {
    await use(sharedTestData);
  },
  correlationId: async ({}, use) => {
    await use(randomUUID());
  },
  apiClient: async ({ playwright, envConfig }, use) => {
    const headers: Record<string, string> = { accept: "application/json" };
    const apiKey = envConfig.apiKey ?? (envConfig.isMock ? sharedTestData.validApiKey : undefined);
    const requestContext: APIRequestContext = await playwright.request.newContext({
      baseURL: envConfig.apiBaseUrl,
      extraHTTPHeaders: headers,
      timeout: 15_000
    });
    const client = new SamApiClient(requestContext, {
      ...envConfig,
      ...(apiKey ? { apiKey } : {})
    });
    await use(client);
    await requestContext.dispose();
  }
});

test.beforeEach(async ({ page, envConfig }, testInfo) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(redactText(message.text()));
  });
  consoleErrors.set(page, errors);
});

test.afterEach(async ({ correlationId, page }, testInfo) => {
  await testInfo.attach("correlation-id", {
    contentType: "text/plain",
    body: Buffer.from(correlationId)
  });
  const errors = consoleErrors.get(page) ?? [];
  if (errors.length) {
    await testInfo.attach("browser-console-errors", {
      contentType: "application/json",
      body: Buffer.from(JSON.stringify(errors, null, 2))
    });
  }
  await recordFailureClassification(testInfo);
});

export { expect } from "@playwright/test";
