import { expect, type APIResponse, type TestInfo } from "@playwright/test";
import type { ZodType } from "zod";
import {
  recordApiResponseValidation,
  recordApiSchemaValidation
} from "../reporting/allure";

export async function expectStatus(response: APIResponse, status: number): Promise<void> {
  const actual = response.status();
  await recordApiResponseValidation(actual === status, actual, status);
  expect(actual).toBe(status);
}

export async function expectJsonContentType(response: APIResponse): Promise<void> {
  expect(response.headers()["content-type"] ?? "").toMatch(/application\/json/i);
}

export async function expectSchema<T>(
  response: APIResponse,
  schema: ZodType<T>
): Promise<T> {
  const payload: unknown = await response.json();
  const result = schema.safeParse(payload);
  await recordApiSchemaValidation(result.success, result.success ? undefined : JSON.stringify(result.error.issues));
  expect(result.success, result.success ? undefined : JSON.stringify(result.error.issues)).toBe(true);
  if (!result.success) throw result.error;
  return result.data;
}

export async function expectLatencyBelow(latencyMs: number, thresholdMs: number): Promise<void> {
  expect(latencyMs).toBeLessThan(thresholdMs);
}

export function expectPaginationBounds(
  payload: {
    totalRecords: number;
    limit?: number | undefined;
    offset?: number | undefined;
  },
  maxLimit: number
): void {
  if (payload.limit !== undefined) expect(payload.limit).toBeGreaterThanOrEqual(1);
  if (payload.limit !== undefined) expect(payload.limit).toBeLessThanOrEqual(maxLimit);
  if (payload.offset !== undefined) expect(payload.offset).toBeGreaterThanOrEqual(0);
  expect(payload.totalRecords).toBeGreaterThanOrEqual(0);
}

export async function attachResponseSummary(
  testInfo: TestInfo,
  response: APIResponse,
  correlationId: string
): Promise<void> {
  await testInfo.attach("redacted-response-summary", {
    contentType: "application/json",
    body: Buffer.from(JSON.stringify({
      status: response.status(),
      contentType: response.headers()["content-type"] ?? "unknown",
      correlationId
    }, null, 2))
  });
}
