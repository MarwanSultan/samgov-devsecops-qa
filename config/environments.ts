export type SamEnvironment = "mock" | "alpha" | "prod";
export type ApiKeyMode = "header" | "query";

export interface SamEnvironmentConfig {
  environment: SamEnvironment;
  apiBaseUrl: string;
  uiBaseUrl: string;
  opportunitiesPath: string;
  entitiesPath: string;
  uiSearchPath: string;
  apiKey?: string;
  apiKeyMode: ApiKeyMode;
  isMock: boolean;
}

const environmentDefaults: Record<SamEnvironment, Pick<SamEnvironmentConfig, "apiBaseUrl" | "uiBaseUrl">> = {
  mock: {
    apiBaseUrl: "http://127.0.0.1:4010",
    uiBaseUrl: "http://127.0.0.1:4010"
  },
  alpha: {
    apiBaseUrl: "https://api-alpha.sam.gov",
    uiBaseUrl: "https://alpha.sam.gov"
  },
  prod: {
    apiBaseUrl: "https://api.sam.gov",
    uiBaseUrl: "https://sam.gov"
  }
};

function enumValue<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  name: string,
  fallback: T
): T {
  if (value === undefined || value === "") return fallback;
  if (allowed.includes(value as T)) return value as T;
  throw new Error(`${name} must be one of: ${allowed.join(", ")}.`);
}

export function loadEnvironmentConfig(env: NodeJS.ProcessEnv = process.env): SamEnvironmentConfig {
  const environment = enumValue(env.SAM_ENV, ["mock", "alpha", "prod"] as const, "SAM_ENV", "mock");
  const apiKeyMode = enumValue(
    env.SAM_API_KEY_MODE,
    ["header", "query"] as const,
    "SAM_API_KEY_MODE",
    environment === "mock" ? "header" : "query"
  );
  const defaults = environmentDefaults[environment];
  const apiKey = env.SAM_API_KEY;

  return {
    environment,
    apiBaseUrl: (env.SAM_API_BASE_URL || defaults.apiBaseUrl).replace(/\/+$/, ""),
    uiBaseUrl: (env.SAM_UI_BASE_URL || defaults.uiBaseUrl).replace(/\/+$/, ""),
    opportunitiesPath: env.SAM_OPPORTUNITIES_PATH || "/opportunities/v2/search",
    entitiesPath: env.SAM_ENTITIES_PATH || "/entity-information/v4/entities",
    uiSearchPath: env.SAM_UI_SEARCH_PATH || (environment === "mock" ? "/search" : "/content/opportunities"),
    ...(apiKey ? { apiKey } : {}),
    apiKeyMode,
    isMock: environment === "mock"
  };
}
