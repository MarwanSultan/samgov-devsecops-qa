import { expect, type Locator, type Page } from "@playwright/test";
import type { SamEnvironmentConfig } from "../../config/environments";
import * as allure from "allure-js-commons";
import { recordUiNavigation } from "../reporting/allure";

export class SamSearchPage {
  readonly keywordInput: Locator;
  readonly noticeTypeSelect: Locator;
  readonly searchButton: Locator;
  readonly results: Locator;
  readonly resultsHeading: Locator;
  readonly noResultsMessage: Locator;

  constructor(
    private readonly page: Page,
    private readonly config: SamEnvironmentConfig
  ) {
    this.keywordInput = page.getByRole("searchbox", { name: /keyword/i });
    this.noticeTypeSelect = page.getByLabel(/notice type/i);
    this.searchButton = page.getByRole("button", { name: /^search$/i });
    this.results = page.getByRole("list", { name: /search results/i });
    this.resultsHeading = page.getByRole("heading", { name: /search results/i });
    this.noResultsMessage = page.getByText(/no results found/i);
  }

  async open(): Promise<void> {
    const url = new URL(this.config.uiSearchPath, `${this.config.uiBaseUrl}/`);
    await recordUiNavigation(url.pathname);
    await allure.step("Navigate to SAM.gov search page", async () => {
      await this.page.goto(url.toString());
    });
    await expect(this.keywordInput).toBeVisible();
  }

  async search(keyword: string, noticeType?: string): Promise<void> {
    await allure.step("Submit SAM.gov search", async () => {
      await this.keywordInput.fill(keyword);
      if (noticeType) await this.noticeTypeSelect.selectOption(noticeType);
      await this.searchButton.click();
    });
  }
}
