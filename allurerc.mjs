import { defineConfig } from "allure";

export default defineConfig({
  name: "SAM.gov Enterprise QA Analytics",
  output: "./allure-report",
  historyPath: process.env.ALLURE_HISTORY_PATH || "./allure-history/history.jsonl",
  historyLimit: Number(process.env.ALLURE_HISTORY_LIMIT || 100),
  appendHistory: true,
  hideLabels: ["correlation_id"],
  categories: [
    {
      name: "Assertion failures",
      matchers: { labels: { failure_category: "assertion_failure" } }
    },
    {
      name: "Infrastructure failures",
      matchers: { labels: { failure_category: "infrastructure_failure" } }
    },
    {
      name: "Test defects",
      matchers: { labels: { failure_category: "test_defect" } }
    },
    {
      name: "Application failures",
      matchers: { labels: { failure_category: "application_failure" } }
    },
    {
      name: "Unclassified failures",
      matchers: { labels: { failure_category: "unclassified" } }
    }
  ],
  plugins: {
    awesome: {
      options: {
        reportLanguage: "en",
        singleFile: false
      }
    }
  }
});
