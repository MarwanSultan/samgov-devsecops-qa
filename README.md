# SAM.gov DevSecOps QA

A hermetic-first Playwright Test framework for SAM.gov Contract Opportunities and Entity Management APIs plus opportunity-search UI flows. Pull-request/local execution uses a deterministic local mock; Alpha and production targets are opt-in.

## Requirements

- Node.js 22.18+
- Docker Engine and Docker Compose (for container runs)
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

The image includes Node, Chromium dependencies/browser, and the Allure Report 3 npm CLI. Mock runs do not consume SAM.gov quota. Compose writes reports into the workspace output directories.

## Switching environments

Copy `.env.example` to `.env` for local environment variables; never commit `.env`. For a live run, set `SAM_ENV=alpha` or `SAM_ENV=prod`, provide `SAM_API_KEY` through the process environment or a secret manager, and run the selected Playwright suite:

```sh
SAM_ENV=alpha SAM_API_KEY="$SAM_API_KEY" npm run test:api
SAM_ENV=prod SAM_API_KEY="$SAM_API_KEY" npm run test:ui
```

The default Alpha and production hosts are `api-alpha.sam.gov` / `api.sam.gov` and `alpha.sam.gov` / `sam.gov`. Override base URLs or endpoint paths with `SAM_API_BASE_URL`, `SAM_UI_BASE_URL`, `SAM_OPPORTUNITIES_PATH`, and `SAM_ENTITIES_PATH` if required by the SAM.gov account or endpoint version.

Mock mode uses the `x-api-key` header, which is covered by the missing/blank/invalid-key tests. Live Alpha/production defaults to SAM.gov's documented `api_key` query parameter. Override `SAM_API_KEY_MODE=header` only when your approved endpoint supports header authentication. Query-mode credentials are never written by this framework to logs or reports, but URL-based credentials may be visible to infrastructure outside the test process.

Live tests can use real rate-limited data and are intentionally excluded from GitHub Actions. CI and the weekly scheduled run use the local mock and require no SAM.gov credentials. Run approved Alpha or production tests manually with the Docker Compose profiles and a secret supplied through the environment.

## Reports and triage

- JUnit XML: `reports/<suffix>-junit.xml`
- Playwright HTML: `playwright-report/<suffix>/index.html`
- Allure results: `allure-results/<suffix>/`
- Allure Report 3 HTML: `allure-report/<suffix>/`
- Playwright traces, screenshots, and videos on failure: `test-results/<suffix>/`
- Consolidated QA dashboard: `reports/dashboard/index.html` with machine-readable metrics in `reports/dashboard/dashboard.json`

### Allure Report 3

Prerequisites and local setup:

- Node.js 22.18 or newer and npm.
- Install project dependencies with `npm ci`.
- Install Chromium with `npx playwright install chromium` when you also plan to run tests.

Run the offline mock suite and then generate the report:

```sh
npm run test:mock-ci
npm run allure:generate
```

To generate a report from existing Allure results, run only:

```sh
npm run allure:generate
```

The generator reads `allure-results/local` by default and exits with an error if that directory is missing or has no `*-result.json` files. The report uses `allurerc.mjs`, records API/UI labels and parameters, and groups failure evidence into assertion, infrastructure, test-defect, application, and unclassified categories.

Open the default `local` report:

```sh
npm run allure:open
```

The default report output is exactly `allure-report/local/index.html`.

Set `REPORT_SUFFIX` to use another results and report directory. For example:

```sh
REPORT_SUFFIX=api-local npm run allure:generate
REPORT_SUFFIX=api-local npm run allure:open
```

This reads `allure-results/api-local` and writes `allure-report/api-local/index.html`.

To generate the default `local` report in Docker from the existing host results:

```sh
REPORT_SUFFIX=local docker compose --profile mock-ci run --build --no-deps --rm mock-ci-tests npm run allure:generate
```

The Compose volume writes the generated report to the host at `allure-report/local/index.html`. GitHub Actions uploads JUnit, Allure results, Allure HTML, Playwright, traces, screenshots, and the dashboard as the `samgov-qa-reports` artifact. API response attachments contain only status, content type, and correlation ID; response bodies and credentials are not logged.

## GitHub Actions

The [QA workflow](./.github/workflows/qa.yml) runs on pushes, pull requests, manual dispatch, and a weekly schedule. GitHub Actions creates a check on the commit automatically; the job is named **Containerized API and UI QA**. Every test suite, type check, dependency audit, dashboard test, and Allure generation command runs in the project Docker image. Pull requests and scheduled runs use the deterministic mock, so they need no SAM.gov API key and do not consume live quota.

The Actions run summary shows build/quality status and Allure Report 3 overall/API/UI test counts. Download **samgov-qa-reports** to open `allure-report/<run-number>/index.html`; it contains JUnit XML, Allure results, Allure Report 3 HTML, Playwright HTML, traces, and screenshots. Branch-specific Allure history is restored from the latest `samgov-allure-history-<branch>` artifact and uploaded for 90 days. The existing dashboard history remains available for the current Node dashboard.

The workflow uses least-privilege read permissions and pins its Actions to commit SHAs. To require the result before merging, configure branch protection or a ruleset and select **Containerized API and UI QA** as a required status check. Scheduled runs are mock-only; approved live Alpha/production execution remains a deliberate manual operation.

### Dependency updates

Dependabot is a GitHub service (not a GitHub Actions workflow). The [Dependabot configuration](./.github/dependabot.yml) opens weekly update PRs for npm packages and GitHub Actions; those PRs run through the same containerized QA workflow.

### QA dashboard

The dashboard aggregates API/UI JUnit files, GitHub Actions run metadata, recorded stage statuses/durations, and `npm audit --json`. Missing, malformed, or empty expected test reports and missing/invalid audit data fail the quality gate while retaining diagnostic output when possible. The overall and API/UI percentages use executed tests (`passed + failed`) as the denominator; skipped cases remain separately visible. Build status and quality status are distinct. SAST and DAST display `NOT_CONFIGURED` unless integrated.

Trend charts use up to the latest ten available Actions runs, including the current run. When prior workflow artifacts are unavailable, the dashboard reports that instead of inventing trend data.

For local checks, run `docker compose --profile mock-ci run --build --rm mock-ci-tests npm run typecheck`, `docker compose --profile mock-ci run --rm mock-ci-tests npm run test:dashboard`, and `docker compose --profile mock-ci run --rm mock-ci-tests`. To troubleshoot missing or invalid values, inspect `reports/dashboard/dashboard.json` (`validation.errors` and `warnings`), confirm the expected `reports/<suite>-<run-number>-junit.xml` files, and review the Actions run log. The generator exits nonzero when strict validation fails.

### Allure Report 3 strategy

Allure Report 3 is the primary detailed test-reporting engine. `allure-playwright` writes result files; `allure` generates the HTML report. The report configuration is in `allurerc.mjs`, and generation is implemented by `scripts/allure/generate.mjs`.

The Allure result model includes:

- Positive, negative, boundary, parameterized, API, UI, regression, and smoke labels.
- API endpoint, HTTP method, response status, response time, response validation, and schema validation parameters.
- UI workflow, browser, navigation path, assertion steps, and browser console-error attachments.
- Stable history IDs for test reliability comparison.
- Failure-category labels for assertion, infrastructure, test-defect, application, and unclassified evidence.

Allure history is stored in `allure-history/history.jsonl`. GitHub Actions restores the latest branch-specific history artifact, generates the current report, and uploads the updated history artifact. Pull-request and main reports are distinguished by branch-specific artifact names. Concurrent runs on the same branch are prevented by the existing workflow concurrency group. Artifact history is retention-bound; a dedicated reporting branch or GitHub Pages deployment can be added if repository settings permit it.

See [docs/ALLURE-REPORTING.md](./docs/ALLURE-REPORTING.md) for the complete reporting strategy and limitations.

## Evidence-based Python metrics

The standard-library-only Python collector reads Allure result files, Allure history, JUnit XML, and npm audit reports without requiring Jenkins credentials or adding a Python dependency:

```sh
npm run metrics:generate
npm run test:metrics
```

It writes `metrics/reports/metrics.json`, `metrics.csv`, `execution_summary.html`, `linkedin-report.png`, and `dashboard-report.png`. The collector uses `reports/local-junit.xml` and `allure-results/local` when present. Pass `--junit` or `--allure-results` repeatedly for another report selection. Jenkins REST metrics remain `NOT_CONFIGURED` until `JENKINS_URL` and `JENKINS_JOB` are supplied.

The JSON report distinguishes verified implementation capabilities, actual execution results, unavailable metrics, and validation warnings. It does not infer code coverage, formal functional/UI workflow coverage, or Jenkins history. A valid npm audit report is distinguished from a successful security gate: the report records zero known vulnerabilities, while SAST, DAST, secret scanning, and container scanning remain `NOT_CONFIGURED`.

## Scope and contract notes

The mock server supplies deterministic API and UI contracts for offline automation. It is not a SAM.gov emulator and its seeded records are test-only. Zod schemas deliberately focus on stable response fields and allow additional upstream fields. Review the official SAM.gov API documentation and current account entitlements before enabling live runs; adjust the configured endpoint paths and schema refinements when the upstream contract changes.

Official references: [Contract Opportunities Public API](https://open.gsa.gov/api/get-opportunities-public-api/) and [Entity Management API](https://open.gsa.gov/api/entity-api/).
