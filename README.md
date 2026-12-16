# SAM.gov DevSecOps QA

A hermetic-first Playwright Test framework for SAM.gov Contract Opportunities and Entity Management APIs plus opportunity-search UI flows. Pull-request/local execution uses a deterministic local mock; Alpha and production targets are opt-in.

## Requirements

- Node.js 20+
- Docker Engine and Docker Compose (for container runs)
- Java 17+ (for local Allure report generation)
- A SAM.gov API key only for live Alpha/production execution

## Local setup and offline run

```sh
npm ci
npx playwright install chromium
npm run typecheck
npm run test:mock-ci
npm run allure:generate
```

The mock-CI command forcibly selects the local stub and mock base URLs, even if a live target is present in the caller's environment. No live SAM.gov calls or API key are needed. Outputs are isolated under `allure-results/local`, `playwright-report/local`, `test-results/local`, and `reports/local-junit.xml`.

The suite contains exactly five test cases in each category (positive, negative, boundary, parameterized, and UI), for 25 tests total.

## Pre-commit checks

Husky installs the repository's pre-commit hook during `npm ci`. After installing Chromium, each commit runs `npm run typecheck` and the complete offline mock suite. These checks do not require SAM.gov credentials or consume live API quota.

Useful focused commands:

```sh
npm run test:smoke
npm run test:api
npm run test:ui
npm run test:negative
npm run test:boundary
npm run test:param
npm run test:regression
npm run security:audit
```

## Container profiles

```sh
docker compose --profile api --profile ui --profile smoke --profile regression --profile mock-ci build
docker compose --profile api run --rm api-tests
docker compose --profile ui run --rm ui-tests
docker compose --profile smoke run --rm smoke-tests
docker compose --profile regression run --rm regression-tests
docker compose --profile mock-ci run --rm mock-ci-tests
```

The image includes Node, Chromium dependencies/browser, Java 17, and the Allure CLI. Mock runs do not consume SAM.gov quota. Compose writes reports into the workspace output directories.

## Switching environments

Copy `.env.example` to `.env` for local environment variables; never commit `.env`. For a live run, set `SAM_ENV=alpha` or `SAM_ENV=prod`, provide `SAM_API_KEY` through the process environment or a secret manager, and run the selected Playwright suite:

```sh
SAM_ENV=alpha SAM_API_KEY="$SAM_API_KEY" npm run test:api
SAM_ENV=prod SAM_API_KEY="$SAM_API_KEY" npm run test:ui
```

The default Alpha and production hosts are `api-alpha.sam.gov` / `api.sam.gov` and `alpha.sam.gov` / `sam.gov`. Override base URLs or endpoint paths with `SAM_API_BASE_URL`, `SAM_UI_BASE_URL`, `SAM_OPPORTUNITIES_PATH`, and `SAM_ENTITIES_PATH` if required by the SAM.gov account or endpoint version.

Mock mode uses the `x-api-key` header, which is covered by the missing/blank/invalid-key tests. Live Alpha/production defaults to SAM.gov's documented `api_key` query parameter. Override `SAM_API_KEY_MODE=header` only when your approved endpoint supports header authentication. Query-mode credentials are never written by this framework to logs or reports, but URL-based credentials may be visible to infrastructure outside the test process.

Live tests can use real rate-limited data and are intentionally excluded from PR defaults. Weekly Jenkins timer builds resolve to Alpha regression and require the `sam-gov-api-key` credential. Manual and PR builds keep the mock default. Production runs should be manually approved and narrowly scoped.

## Reports and triage

- JUnit XML: `reports/<suffix>-junit.xml`
- Playwright HTML: `playwright-report/<suffix>/index.html`
- Allure results: `allure-results/<suffix>/`
- Playwright traces, screenshots, and videos on failure: `test-results/<suffix>/`

Run `npm run allure:generate` then `npm run allure:open` to view the default `local` Allure results. CI archives test results and publishes JUnit/Allure/Playwright reports. API response attachments contain only status, content type, and correlation ID; response bodies and credentials are not logged.

## Jenkins

Install Docker/Compose and the Jenkins JUnit, Allure, and HTML Publisher plugins. Configure a Jenkins **Secret text** credential with ID `sam-gov-api-key`. The pipeline polls SCM every five minutes and also runs a weekly scheduled build. Automatic SCM builds are forced to mock regression; the weekly timer selects Alpha regression; manual builds use the selected parameters. For faster push-triggered builds, configure an SCM webhook in Jenkins and your Git provider.

The pipeline installs/typechecks/audits dependencies in a Node container, builds the browser test image, runs independent API/UI stages, and publishes artifacts in `post` actions. Live execution injects the API key only through `withCredentials`; avoid enabling shell tracing or printing environment variables.

The weekly cron trigger selects Alpha regression; automatic SCM builds force mock regression. `TEST_TAGS` accepts a Playwright grep expression such as `@negative`.

## Scope and contract notes

The mock server supplies deterministic API and UI contracts for offline automation. It is not a SAM.gov emulator and its seeded records are test-only. Zod schemas deliberately focus on stable response fields and allow additional upstream fields. Review the official SAM.gov API documentation and current account entitlements before enabling live runs; adjust the configured endpoint paths and schema refinements when the upstream contract changes.

Official references: [Contract Opportunities Public API](https://open.gsa.gov/api/get-opportunities-public-api/) and [Entity Management API](https://open.gsa.gov/api/entity-api/).
