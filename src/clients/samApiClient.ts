import { performance } from "node:perf_hooks";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import type { SamEnvironmentConfig } from "../../config/environments";
import { configureRedaction, logEvent, redactText } from "../utils/logger";
import {
  recordApiError,
  recordApiRequest,
  recordApiResponse
} from "../reporting/allure";

export type QueryValue = string | number | boolean;
export type QueryParams = Record<string, QueryValue>;

export interface RequestOptions {
  apiKey?: string | null;
  correlationId?: string;
  retryMaxAttempts?: number;
}

export class SamApiClient {
  private readonly retryMaxAttempts: number;
  private readonly retryBaseDelayMs: number;

  constructor(
    private readonly request: APIRequestContext,
    private readonly config: SamEnvironmentConfig,
    retryMaxAttempts = Number(process.env.SAM_RETRY_MAX_ATTEMPTS ?? 3),
    retryBaseDelayMs = Number(process.env.SAM_RETRY_BASE_DELAY_MS ?? 100)
  ) {
    this.retryMaxAttempts = Number.isInteger(retryMaxAttempts) && retryMaxAttempts > 0
      ? retryMaxAttempts
      : 3;
    this.retryBaseDelayMs = Number.isFinite(retryBaseDelayMs) && retryBaseDelayMs >= 0
      ? retryBaseDelayMs
      : 100;
    configureRedaction(config.apiKey);
  }

  searchOpportunities(params: QueryParams, options: RequestOptions = {}): Promise<APIResponse> {
    return this.get(this.config.opportunitiesPath, params, options);
  }

  searchEntities(params: QueryParams, options: RequestOptions = {}): Promise<APIResponse> {
    return this.get(this.config.entitiesPath, params, options);
  }

  private async get(path: string, params: QueryParams, options: RequestOptions): Promise<APIResponse> {
    const correlationId = options.correlationId ?? crypto.randomUUID();
    const apiKey = options.apiKey === undefined ? this.config.apiKey : options.apiKey;
    if (!this.config.isMock && !apiKey?.trim()) {
      throw new Error(`SAM_API_KEY is required when SAM_ENV=${this.config.environment} and API tests run.`);
    }
    const headers: Record<string, string> = { "x-correlation-id": correlationId };
    const query: Record<string, string | number | boolean> = { ...params };
    await recordApiRequest(path, "GET");

    if (apiKey !== undefined && apiKey !== null) {
      if (this.config.apiKeyMode === "header") headers["x-api-key"] = apiKey;
      else query.api_key = apiKey;
    }

    const requestedAttempts = options.retryMaxAttempts ?? this.retryMaxAttempts;
    const attempts = Number.isInteger(requestedAttempts) && requestedAttempts > 0
      ? requestedAttempts
      : this.retryMaxAttempts;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const startedAt = performance.now();
      let response: APIResponse;
      try {
        response = await this.request.get(path, { params: query, headers });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const safeMessage = redactText(message, apiKey ?? undefined);
        logEvent("error", "sam_api_request_failed", {
          method: "GET",
          path,
          attempt,
          correlationId,
          error: safeMessage
        });
        await recordApiError(safeMessage);
        throw new Error(safeMessage);
      }
      const latencyMs = Math.round(performance.now() - startedAt);
      await recordApiResponse(path, response.status(), latencyMs);
      logEvent(response.status() === 429 || response.status() >= 500 ? "warn" : "info", "sam_api_response", {
        method: "GET",
        path,
        status: response.status(),
        latencyMs,
        attempt,
        correlationId
      });

      if (!this.isRetryable(response.status()) || attempt === attempts) return response;
      await this.delay(this.retryDelay(response, attempt));
    }
    throw new Error("Request retry loop ended unexpectedly.");
  }

  private isRetryable(status: number): boolean {
    return status === 429 || status >= 500;
  }

  private retryDelay(response: APIResponse, attempt: number): number {
    const retryAfter = response.headers()["retry-after"];
    if (retryAfter && /^\d+$/.test(retryAfter)) {
      return Math.min(Number(retryAfter) * 1000, 5000);
    }
    return Math.min(this.retryBaseDelayMs * 2 ** (attempt - 1), 2000);
  }

  private delay(milliseconds: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
  }
}
