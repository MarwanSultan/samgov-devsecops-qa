# Architecture and DevSecOps Strategy

## Components and trust boundaries

- Playwright Test owns API and browser tests in TypeScript.
- `SamApiClient` wraps Playwright `APIRequestContext`, adds correlation IDs, centralizes authentication, and retries only 429/5xx responses with bounded exponential backoff.
- Versioned Zod schemas in `src/schemas` validate success and controlled error envelopes at test time.
- `mock/server.mjs` is an isolated local HTTP stub for predictable PR/CI runs. It implements fixture-only API contracts, pagination/date validation, failure injection, and a small accessible search portal.
- `SamSearchPage` isolates browser selectors from UI test cases.
- Allure, JUnit XML, and Playwright HTML output use per-run suffixes so parallel API/UI CI stages do not overwrite each other's output.

## Shift-left and rate-limit controls

1. Default environment is `mock`. Pull requests and local CI tests target only the stub and cannot consume SAM.gov quota.
2. The stub deterministically simulates invalid credentials, malformed parameters, boundary windows, 429, and 503 responses.
3. Live Alpha/production targets require `SAM_ENV` and an API key from an environment secret. Production is opt-in; use Alpha for scheduled live regression when permitted.
4. Retry attempts are capped and delays honor numeric `Retry-After` values with a five-second ceiling. Retry tests use the stub only.
5. Update schemas when upstream contracts change; do not broaden them merely to make a failing live response pass.

## Authentication and secrets

- `.env` is ignored; `.env.example` contains only non-secret defaults.
- Jenkins stores the API key as Secret text (`sam-gov-api-key`) and injects it via `withCredentials`.
- The logger never serializes request headers, query strings, API response bodies, or request payloads. Sensitive-key, configured-secret, email, and phone redaction is applied to structured log fields.
- Correlation IDs and response status/content type may be attached to Allure; API key values and raw API response content are not attached.
- Mock mode defaults to `x-api-key`. Live Alpha/production defaults to SAM.gov's documented `api_key` query parameter; header mode is configurable where supported. Query-mode credentials are redacted from errors/logs but may be captured by external URL/access logs.

## Supply-chain and security hooks

- Exact package versions plus `package-lock.json`; use `npm ci`.
- `npm run security:audit` runs `npm audit --audit-level=high`; Jenkins executes it before tests.
- Keep SAST/dependency scanning in the CI control plane (e.g. CodeQL or Snyk) and run DAST only against an approved non-production target. The test framework does not probe production for security vulnerabilities.
- Container builds install Chromium's required OS libraries and Java 17 for Allure CLI. Use trusted, patched base images and rebuild regularly.

The current upstream references are the [Contract Opportunities Public API](https://open.gsa.gov/api/get-opportunities-public-api/) and [Entity Management API](https://open.gsa.gov/api/entity-api/). `SAM_API_CONTRACT_VERSION` labels this framework's schema set; it is not a claim about a SAM.gov API version.

## Jenkins and reporting

Declarative `Jenkinsfile` has `TARGET_ENV`, `TEST_SUITE`, and `TEST_TAGS` parameters, polls SCM every five minutes, and runs a weekly cron trigger that resolves to Alpha regression. Automatic SCM builds are forced to mock regression; manual builds use the selected parameters. Configure a source-control webhook in Jenkins for lower-latency push-triggered builds. API and UI suites can run in parallel with unique report suffixes. Live API tests bind the secret only in the relevant `sh` block. `post` publishes JUnit, Allure and Playwright HTML reports and archives traces, screenshots, and videos from failed tests.

Husky's tracked pre-commit hook runs TypeScript typechecking and the hermetic mock suite before commits. It requires the project dependencies and Playwright Chromium browser to be installed.

Weekly timer builds explicitly resolve to Alpha; the parameter default remains `mock` for manual/PR builds. Avoid exposing API keys in command text, console output, artifacts, traces, or build metadata.
