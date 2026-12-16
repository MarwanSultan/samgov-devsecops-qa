import { test, expect } from "../../src/fixtures/testFixtures";
import { testData as sharedTestData } from "../../config/test-data";
import { ApiErrorSchema } from "../../src/schemas/samSchemas";
import { expectSchema, expectStatus } from "../../src/utils/assertions";

test("API negative @api @negative @regression - missing API key is rejected without disclosure", async ({
  apiClient,
  testData,
  correlationId
}) => {
  const response = await apiClient.searchOpportunities({
    ...testData.dateWindow,
    limit: 10,
    offset: 0
  }, { apiKey: null, correlationId });

  expect([401, 403]).toContain(response.status());
  const error = await expectSchema(response, ApiErrorSchema);
  const body = JSON.stringify(error);
  expect(body).not.toContain(testData.validApiKey);
  expect(body).not.toMatch(/stack|\/workspace|node_modules/i);
});

test("API negative @api @negative @regression - blank and invalid API keys are rejected", async ({
  apiClient,
  testData,
  correlationId
}) => {
  for (const apiKey of sharedTestData.invalidApiKeys) {
    const response = await apiClient.searchOpportunities({
      ...testData.dateWindow,
      limit: 10,
      offset: 0
    }, { apiKey, correlationId });
    expect([401, 403]).toContain(response.status());
    const error = await expectSchema(response, ApiErrorSchema);
    if (apiKey) expect(JSON.stringify(error)).not.toContain(apiKey);
    expect(JSON.stringify(error)).not.toMatch(/stack|\/workspace|node_modules/i);
  }
});

test("API negative @api @negative @regression - missing required dates return a controlled error", async ({
  apiClient,
  correlationId
}) => {
  const response = await apiClient.searchOpportunities({ limit: 10, offset: 0 }, { correlationId });
  await expectStatus(response, 400);
  const error = await expectSchema(response, ApiErrorSchema);
  expect(JSON.stringify(error)).not.toMatch(/stack|\/workspace|node_modules/i);
});

test("API negative @api @negative @regression - entity lookup rejects a missing key in the mock contract", async ({
  apiClient,
  correlationId,
  envConfig
}) => {
  test.skip(!envConfig.isMock, "Entity public-data endpoints can allow unauthenticated access.");
  const response = await apiClient.searchEntities({ q: "government" }, {
    apiKey: null,
    correlationId
  });
  expect([401, 403]).toContain(response.status());
  await expectSchema(response, ApiErrorSchema);
});

test("API negative @api @negative @regression - malformed dates, filters, and parameter bounds return safe errors", async ({
  apiClient,
  testData,
  correlationId,
  envConfig
}) => {
  test.skip(!envConfig.isMock, "Request-validation edge cases are deterministic in the local stub.");
  const invalidCases = [
    ...sharedTestData.invalidQueries,
    { name: "malformed numeric parameter", params: { limit: "NaN" } }
  ];

  for (const testCase of invalidCases) {
    const response = await apiClient.searchOpportunities({
      ...testData.dateWindow,
      limit: 10,
      offset: 0,
      ...testCase.params
    }, { correlationId });
    await expectStatus(response, 400);
    const error = await expectSchema(response, ApiErrorSchema);
    expect(JSON.stringify(error)).not.toMatch(/stack|\/workspace|node_modules/i);
  }
});
