import { test, expect } from "../../src/fixtures/testFixtures";
import { SamSearchPage } from "../../src/pages/SamSearchPage";

test("UI smoke @ui @smoke - searches opportunities by keyword", async ({ page, envConfig }) => {
  const searchPage = new SamSearchPage(page, envConfig);
  await searchPage.open();
  await searchPage.search("cloud support");

  await expect(searchPage.resultsHeading).toBeVisible();
  await expect(searchPage.results.getByRole("listitem").first()).toContainText(/cloud support/i);
});

test("UI regression @ui @regression - applies a notice type filter", async ({ page, envConfig }) => {
  const searchPage = new SamSearchPage(page, envConfig);
  await searchPage.open();
  await searchPage.search("engineering", "r");

  await expect(searchPage.results.getByRole("listitem").first()).toContainText(/notice r/i);
});

test("UI boundary @ui @boundary @regression - keyword length is bounded", async ({ page, envConfig }) => {
  const searchPage = new SamSearchPage(page, envConfig);
  await searchPage.open();
  await searchPage.keywordInput.fill("x".repeat(256));
  await expect(searchPage.keywordInput).toHaveValue("x".repeat(128));
});

test("UI regression @ui @regression - no-results state is clear and stable", async ({ page, envConfig }) => {
  const searchPage = new SamSearchPage(page, envConfig);
  await searchPage.open();
  await searchPage.search("no-results");

  await expect(searchPage.noResultsMessage).toBeVisible();
  await expect(searchPage.results.getByRole("listitem")).toHaveCount(0);
});

test("UI regression @ui @regression - new searches replace prior results", async ({ page, envConfig }) => {
  const searchPage = new SamSearchPage(page, envConfig);
  await searchPage.open();
  await searchPage.search("first query");
  await expect(searchPage.results.getByRole("listitem")).toHaveCount(1);

  await searchPage.search("no-results");
  await expect(searchPage.noResultsMessage).toBeVisible();
  await expect(searchPage.results.getByRole("listitem")).toHaveCount(0);
});
