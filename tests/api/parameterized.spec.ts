import { test, expect } from "../../src/fixtures/testFixtures";
import { testData as sharedTestData } from "../../config/test-data";
import { OpportunitiesResponseSchema } from "../../src/schemas/samSchemas";
import { expectSchema, expectStatus } from "../../src/utils/assertions";

test.describe("Parameterized API filters @api @param @regression", () => {
  for (const testCase of sharedTestData.parameterizedOpportunitySearches) {
    test(`filters by ${testCase.name}`, async ({ apiClient, testData, correlationId }) => {
      const response = await apiClient.searchOpportunities({
        ...testData.dateWindow,
        limit: 10,
        offset: 0,
        ptype: testCase.ptype,
        ncode: testCase.ncode,
        ...(testCase.typeOfSetAside ? { typeOfSetAside: testCase.typeOfSetAside } : {})
      }, { correlationId });

      await expectStatus(response, 200);
      const payload = await expectSchema(response, OpportunitiesResponseSchema);
      expect(payload.opportunitiesData.length).toBeLessThanOrEqual(10);
    });
  }
});
