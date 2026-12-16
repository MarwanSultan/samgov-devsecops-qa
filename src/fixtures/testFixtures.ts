import { randomUUID } from "node:crypto";
import { test as base, type APIRequestContext } from "@playwright/test";
import type { SamEnvironmentConfig } from "../../config/environments";
import { loadEnvironmentConfig } from "../../config/environments";
import { testData as sharedTestData } from "../../config/test-data";
import { SamApiClient } from "../clients/samApiClient";

interface Fixtures {
  apiClient: SamApiClient;
  testData: typeof sharedTestData;
  envConfig: SamEnvironmentConfig;
  correlationId: string;
}

export const test = base.extend<Fixtures>({
  envConfig: async ({}, use) => {
    await use(loadEnvironmentConfig());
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

test.afterEach(async ({ correlationId }, testInfo) => {
  await testInfo.attach("correlation-id", {
    contentType: "text/plain",
    body: Buffer.from(correlationId)
  });
});

export { expect } from "@playwright/test";
