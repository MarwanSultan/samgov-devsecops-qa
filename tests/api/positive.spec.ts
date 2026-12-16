import { performance } from "node:perf_hooks";
import { test, expect } from "../../src/fixtures/testFixtures";
import { EntityResponseSchema, OpportunitiesResponseSchema } from "../../src/schemas/samSchemas";
import {
  attachResponseSummary,
  expectJsonContentType,
  expectLatencyBelow,
  expectPaginationBounds,
  expectSchema,
  expectStatus
} from "../../src/utils/assertions";

test("API positive @api @positive @smoke - opportunities search returns a valid contract", async ({
  apiClient,
  testData,
  correlationId
}, testInfo) => {
  const startedAt = performance.now();
  const response = await apiClient.searchOpportunities({
    ...testData.dateWindow,
    limit: 10,
    offset: 0
  }, { correlationId });
  const latencyMs = performance.now() - startedAt;

  await expectStatus(response, 200);
  await expectJsonContentType(response);
  const payload = await expectSchema(response, OpportunitiesResponseSchema);
  expectPaginationBounds(payload, 100);
  await expectLatencyBelow(latencyMs, 10_000);
  await attachResponseSummary(testInfo, response, correlationId);
});

test("API positive @api @positive @smoke - entity lookup returns a valid contract", async ({
  apiClient,
  correlationId
}, testInfo) => {
  const response = await apiClient.searchEntities({
    q: "government",
    limit: 10,
    offset: 0
  }, { correlationId });

  await expectStatus(response, 200);
  await expectJsonContentType(response);
  const payload = await expectSchema(response, EntityResponseSchema);
  expectPaginationBounds(payload, 100);
  await attachResponseSummary(testInfo, response, correlationId);
});

test("API positive @api @positive @regression - opportunities honor a one-record page request", async ({
  apiClient,
  testData,
  correlationId
}) => {
  const response = await apiClient.searchOpportunities({
    ...testData.dateWindow,
    limit: 1,
    offset: 0
  }, { correlationId });
  await expectStatus(response, 200);
  const payload = await expectSchema(response, OpportunitiesResponseSchema);
  expect(payload.opportunitiesData.length).toBeLessThanOrEqual(1);
  if (payload.limit !== undefined) expect(payload.limit).toBe(1);
});

test("API positive @api @positive @regression - opportunities accept a valid notice and NAICS filter", async ({
  apiClient,
  testData,
  correlationId
}) => {
  const response = await apiClient.searchOpportunities({
    ...testData.dateWindow,
    limit: 10,
    offset: 0,
    ptype: "o",
    ncode: "541511",
    typeOfSetAside: "WOSB"
  }, { correlationId });
  await expectStatus(response, 200);
  const payload = await expectSchema(response, OpportunitiesResponseSchema);
  expectPaginationBounds(payload, 100);
});

test("API positive @api @positive @regression - entity lookup accepts a UEI filter", async ({
  apiClient,
  correlationId
}) => {
  const response = await apiClient.searchEntities({ ueiSAM: "123456789012" }, { correlationId });
  await expectStatus(response, 200);
  await expectJsonContentType(response);
  const payload = await expectSchema(response, EntityResponseSchema);
  expectPaginationBounds(payload, 100);
});
