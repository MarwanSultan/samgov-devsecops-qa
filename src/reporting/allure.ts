import { createHash } from "node:crypto";
import * as allure from "allure-js-commons";
import type { TestInfo } from "@playwright/test";
import type { SamEnvironmentConfig } from "../../config/environments";

type TestType = "api" | "ui";
type TestCategory = "positive" | "negative" | "boundary" | "parameterized" | "ui" | "unclassified";

function classification(testInfo: TestInfo): {
  type: TestType;
  category: TestCategory;
  tags: string[];
} {
  const title = testInfo.titlePath.join(" ").toLowerCase();
  const file = testInfo.file.replaceAll("\\", "/").toLowerCase();
  const type: TestType = file.includes("/api/") || title.includes("@api") ? "api" : "ui";
  let category: TestCategory = "unclassified";
  if (title.includes("@param") || title.includes("parameterized")) category = "parameterized";
  for (const candidate of ["positive", "negative", "boundary", "parameterized"] as const) {
    if (title.includes(`@${candidate}`) || title.includes(candidate)) category = candidate;
  }
  if (type === "ui" && category === "unclassified") category = "ui";
  const tags = [...title.matchAll(/@([a-z-]+)/g)]
    .map((match) => match[1])
    .filter((tag): tag is string => tag !== undefined);
  return { type, category, tags };
}

function historyId(testInfo: TestInfo): string {
  const identity = `${testInfo.project.name}:${testInfo.file}:${testInfo.titlePath.join("::")}`;
  return createHash("sha256").update(identity).digest("hex");
}

export async function configureAllureTest(
  testInfo: TestInfo,
  environment: SamEnvironmentConfig
): Promise<void> {
  const { type, category, tags } = classification(testInfo);
  const feature = type === "api" ? "API Automation" : "UI Automation";
  const suite = type === "api" ? "API Testing" : "UI Testing";
  const story = category === "unclassified"
    ? "SAM.gov workflow"
    : `${category[0]!.toUpperCase()}${category.slice(1)} testing`;

  await allure.epic("SAM.gov QA Automation");
  await allure.feature(feature);
  await allure.story(story);
  await allure.parentSuite("SAM.gov QA");
  await allure.suite(suite);
  await allure.subSuite(`${category[0]!.toUpperCase()}${category.slice(1)} tests`);
  await allure.tags(...tags);
  await allure.label("test_type", type);
  await allure.label("test_category", category);
  await allure.label("environment", environment.environment);
  await allure.label("component", type);
  await allure.parameter("environment", environment.environment);
  await allure.parameter("test_type", type);
  await allure.parameter("test_category", category);
  await allure.historyId(historyId(testInfo));
}

export async function recordFailureClassification(testInfo: TestInfo): Promise<void> {
  if (testInfo.status !== "failed") return;
  const message = `${testInfo.error?.message ?? ""}\n${testInfo.error?.stack ?? ""}`.toLowerCase();
  let category = "unclassified";
  if (/expected|to be|to equal|assertion/.test(message)) category = "assertion_failure";
  if (/net::|econn|connection refused|browser has been closed|timeout/.test(message)) {
    category = "infrastructure_failure";
  }
  if (/typeerror|referenceerror|syntaxerror|cannot read properties/.test(message)) {
    category = "test_defect";
  }
  await allure.label("failure_category", category);
  await allure.parameter("failure_category", category);
}

export async function recordApiRequest(path: string, method: string): Promise<void> {
  const area = path.includes("opportunities") ? "opportunities" : "entities";
  await allure.label("api_endpoint", path);
  await allure.label("functional_area", area);
  await allure.parameter("api_endpoint", path);
  await allure.parameter("http_method", method);
}

export async function recordApiResponse(
  path: string,
  status: number,
  responseTimeMs: number
): Promise<void> {
  await allure.label("api_endpoint", path);
  await allure.parameter("api_response_status", String(status));
  await allure.parameter("api_response_time_ms", String(responseTimeMs));
  await allure.metric("api_response_time_ms", responseTimeMs);
}

export async function recordApiResponseValidation(
  passed: boolean,
  actual: number,
  expected: number
): Promise<void> {
  await allure.parameter("response_validation", passed ? "passed" : "failed");
  await allure.parameter("response_status_actual", String(actual));
  await allure.parameter("response_status_expected", String(expected));
}

export async function recordApiSchemaValidation(
  passed: boolean,
  errorDetails?: string
): Promise<void> {
  await allure.parameter("schema_validation", passed ? "passed" : "failed");
  if (errorDetails) await allure.parameter("schema_error", errorDetails);
}

export async function recordApiError(message: string): Promise<void> {
  await allure.parameter("api_error", message);
  await allure.label("failure_category", "infrastructure_failure");
}

export async function recordUiWorkflow(workflow: string): Promise<void> {
  await allure.label("ui_workflow", workflow);
  await allure.parameter("ui_workflow", workflow);
  await allure.parameter("browser", "chromium");
}

export async function recordUiNavigation(path: string): Promise<void> {
  await allure.parameter("ui_navigation_path", path);
}
