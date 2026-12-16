import { test, expect } from "../../src/fixtures/testFixtures";
import { ApiErrorSchema, OpportunitiesResponseSchema } from "../../src/schemas/samSchemas";
import { expectPaginationBounds, expectSchema, expectStatus } from "../../src/utils/assertions";

function formatSamDate(date: Date): string {
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${month}/${day}/${date.getUTCFullYear()}`;
}

test("API boundary @api @boundary @regression - minimum and maximum page limits are accepted", async ({
  apiClient,
  testData,
  correlationId
}) => {
  for (const limit of [testData.paginationBounds.minimumLimit, testData.paginationBounds.maximumLimit]) {
    const response = await apiClient.searchOpportunities({
      ...testData.dateWindow,
      limit,
      offset: testData.paginationBounds.firstOffset
    }, { correlationId });
    await expectStatus(response, 200);
    const payload = await expectSchema(response, OpportunitiesResponseSchema);
    expect(payload.limit).toBe(limit);
    expectPaginationBounds(payload, testData.paginationBounds.maximumLimit);
  }
});

test("API boundary @api @boundary @regression - offset beyond available pages returns an empty result set", async ({
  apiClient,
  testData,
  correlationId,
  envConfig
}) => {
  test.skip(!envConfig.isMock, "The stub defines the empty-result boundary deterministically.");
  const response = await apiClient.searchOpportunities({
    ...testData.dateWindow,
    limit: 10,
    offset: testData.paginationBounds.beyondAvailableOffset
  }, { correlationId });
  await expectStatus(response, 200);
  const payload = await expectSchema(response, OpportunitiesResponseSchema);
  expect(payload.totalRecords).toBe(0);
  expect(payload.opportunitiesData).toHaveLength(0);
});

test("API boundary @api @boundary @regression - same-day and maximum date windows are accepted", async ({
  apiClient,
  testData,
  correlationId
}) => {
  const end = new Date();
  const sameDay = formatSamDate(end);
  const sameDayResponse = await apiClient.searchOpportunities({
    postedFrom: sameDay,
    postedTo: sameDay,
    limit: 1,
    offset: 0
  }, { correlationId });
  await expectStatus(sameDayResponse, 200);
  await expectSchema(sameDayResponse, OpportunitiesResponseSchema);

  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - testData.maxDateSpanDays);
  const maxWindowResponse = await apiClient.searchOpportunities({
    postedFrom: formatSamDate(start),
    postedTo: formatSamDate(end),
    limit: 1,
    offset: 0
  }, { correlationId });
  await expectStatus(maxWindowResponse, 200);
  await expectSchema(maxWindowResponse, OpportunitiesResponseSchema);
});

test("API boundary @api @boundary @regression - date range beyond the maximum is rejected", async ({
  apiClient,
  testData,
  correlationId
}) => {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - testData.maxDateSpanDays - 1);
  const response = await apiClient.searchOpportunities({
    postedFrom: formatSamDate(start),
    postedTo: formatSamDate(end),
    limit: 1,
    offset: 0
  }, { correlationId });
  await expectStatus(response, 400);
  await expectSchema(response, ApiErrorSchema);
});

test("API boundary @api @boundary @regression - retries transient errors and caps persistent retries", async ({
  apiClient,
  testData,
  correlationId,
  envConfig
}) => {
  test.skip(!envConfig.isMock, "Transient responses are deterministic only in the local mock.");
  for (const simulation of ["rate-limit", "service-unavailable"]) {
    const response = await apiClient.searchOpportunities({
      ...testData.dateWindow,
      limit: 10,
      offset: 0,
      simulate: simulation
    }, { correlationId });
    await expectStatus(response, 200);
    expect(response.headers()["x-mock-attempts"]).toBe("2");
    await expectSchema(response, OpportunitiesResponseSchema);
  }

  const persistentError = await apiClient.searchOpportunities({
    ...testData.dateWindow,
    limit: 10,
    offset: 0,
    simulate: "always-unavailable"
  }, { correlationId, retryMaxAttempts: 2 });
  await expectStatus(persistentError, 503);
  expect(persistentError.headers()["x-mock-attempts"]).toBe("2");
  await expectSchema(persistentError, ApiErrorSchema);
});
