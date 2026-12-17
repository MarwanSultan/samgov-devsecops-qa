# Architecture and DevSecOps Strategy

## Components and trust boundaries

- Playwright Test owns API and browser tests in TypeScript.
- `SamApiClient` wraps Playwright `APIRequestContext`, adds correlation IDs, centralizes authentication, and retries only 429/5xx responses with bounded exponential backoff.
- Versioned Zod schemas in `src/schemas` validate success and controlled error envelopes at test time.
- `mock/server.mjs` is an isolated local HTTP stub for predictable PR/CI runs. It implements fixture-only API contracts, pagination/date validation, failure injection, and a small accessible search portal.
- `SamSearchPage` isolates browser selectors from UI test cases.
- Allure Report 3, JUnit XML, and Playwright HTML output use per-run suffixes so parallel API/UI CI stages do not overwrite each other's output.

## Shift-left and rate-limit controls

1. Default environment is `mock`. Pull requests and local CI tests target only the stub and cannot consume SAM.gov quota.
2. The stub deterministically simulates invalid credentials, malformed parameters, boundary windows, 429, and 503 responses.
3. Live Alpha/production targets require `SAM_ENV` and an API key from an environment secret. Production is opt-in; use Alpha for scheduled live regression when permitted.
4. Retry attempts are capped and delays honor numeric `Retry-After` values with a five-second ceiling. Retry tests use the stub only.
5. Update schemas when upstream contracts change; do not broaden them merely to make a failing live response pass.

## Authentication and secrets

- `.env` is ignored; `.env.example` contains only non-secret defaults.
- GitHub Actions uses no SAM.gov credential for pull-request, push, or scheduled runs; they target the local mock service.
- The logger never serializes request headers, query strings, API response bodies, or request payloads. Sensitive-key, configured-secret, email, and phone redaction is applied to structured log fields.
- Correlation IDs and response status/content type may be attached to Allure; API key values and raw API response content are not attached.
- Mock mode defaults to `x-api-key`. Live Alpha/production defaults to SAM.gov's documented `api_key` query parameter; header mode is configurable where supported. Query-mode credentials are redacted from errors/logs but may be captured by external URL/access logs.

## Supply-chain and security hooks

- Exact package versions plus `package-lock.json`; use `npm ci`.
- `npm run security:audit` runs `npm audit --audit-level=high` inside the test container before API/UI execution.
- Dependabot is configured as a GitHub service in `.github/dependabot.yml` for weekly npm and GitHub Actions updates; update PRs run the same CI checks.
- Keep SAST/dependency scanning in the CI control plane (e.g. CodeQL or Snyk) and run DAST only against an approved non-production target. The test framework does not probe production for security vulnerabilities.
- Container builds install Chromium's required OS libraries and Node 24 for the Allure Report 3 npm CLI. Use trusted, patched base images and rebuild regularly.

The current upstream references are the [Contract Opportunities Public API](https://open.gsa.gov/api/get-opportunities-public-api/) and [Entity Management API](https://open.gsa.gov/api/entity-api/). `SAM_API_CONTRACT_VERSION` labels this framework's schema set; it is not a claim about a SAM.gov API version.

## GitHub Actions and reporting

`.github/workflows/qa.yml` runs for pushes, pull requests, manual dispatches, and a weekly schedule. GitHub Actions creates the commit check automatically. The job builds the browser test image and executes dependency installation, TypeScript validation, dashboard tests, npm audit, API/UI tests, and Allure report generation in Docker containers. The scheduled job is mock-only; live SAM.gov calls remain a deliberate manual operation.

The workflow uses pinned first-party Actions, read-only repository/action permissions, concurrency cancellation, and no SAM.gov secret on the normal CI path. It writes a Markdown test summary to the Actions run, publishes the dashboard/JUnit/Allure/Playwright outputs as artifacts, and downloads up to ten prior dashboard JSON artifacts for trends. `GITHUB_TOKEN` is limited to reading workflow history; the workflow's status check is provided by GitHub itself.

The Allure Report 3 generator consumes API/UI result directories, preserves branch-specific history in `allure-history/history.jsonl`, and writes `allure-report/<run>/index.html`. `allurerc.mjs` enables the Awesome report plugin and evidence-based failure categories. The existing dashboard generator at `scripts/dashboard/generate.mjs` consumes per-suite JUnit files, GitHub Actions build metadata, recorded stage JSON, `npm-audit.json`, and prior archived run summaries. It writes `reports/dashboard/index.html` and `dashboard.json` with test metrics, validation errors, security indicators, stage durations, and trends. Missing, malformed, or zero-execution expected JUnit reports and absent/invalid audit JSON fail strict validation while preserving diagnostic output where possible. Stages without a record are shown as `NOT_RECORDED`, never success. SAST/DAST are `NOT_CONFIGURED` unless integrated.

GitHub artifacts include the static dashboard, JUnit XML, Allure results/report, Playwright HTML, traces, screenshots, and videos. Test pass/failure rates use `passed + failed` as the denominator; skipped cases remain separate. Historical success rate uses recorded successful, failed, and unstable runs; pass rate, failures, and duration use archived dashboard values. If prior artifacts are missing or expired, history is clearly unavailable.

Husky's pre-commit hook runs TypeScript typechecking and the hermetic mock suite before commits. It requires the project dependencies and Playwright Chromium browser to be installed.
