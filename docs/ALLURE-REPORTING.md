# Allure Report 3 Reporting Strategy

## Purpose

Allure Report 3 is the primary detailed test-reporting engine. Playwright remains the test runner, Docker remains the execution environment, and GitHub Actions remains the CI control plane.

## Result and report flow

1. Playwright Test executes API and UI suites.
2. `allure-playwright` writes per-run Allure result files under `allure-results/<suffix>`.
3. `scripts/allure/generate.mjs` validates result directories and invokes the Allure Report 3 CLI.
4. `allurerc.mjs` enables the Awesome report plugin, failure categories, and history persistence.
5. The HTML report is written to `allure-report/<suffix>`.
6. GitHub Actions uploads results, HTML, JUnit, Playwright HTML, traces, screenshots, and videos.

## Metadata model

The shared `src/reporting/allure.ts` helper adds:

- Epic, feature, story, parent suite, suite, and sub-suite hierarchy.
- API/UI test type and positive/negative/boundary/parameterized/UI category labels.
- Regression and smoke tags from existing test titles.
- Environment and stable history IDs.
- API endpoint, functional area, method, response status, response time, response validation, and schema validation.
- UI workflow, browser, navigation path, and assertion steps.
- Browser console-error attachments.

API response attachments remain redacted summaries. Credentials, raw API response bodies, and request query strings are not attached.

## Failure classification

Failure categories are evidence-based:

- `assertion_failure`: assertion or expected-value error evidence.
- `infrastructure_failure`: network, connection, browser-close, or timeout evidence.
- `test_defect`: JavaScript type/reference/syntax error evidence.
- `application_failure`: reserved for an explicitly supported application-defect signal.
- `unclassified`: no supported classification evidence.

The implementation never labels every failure as an application defect.

## Historical reporting

Allure Report 3 writes history points to `allure-history/history.jsonl`. GitHub Actions:

1. Calculates a sanitized branch/ref suffix.
2. Restores the latest `samgov-allure-history-<branch>` artifact.
3. Generates the current report with the restored history.
4. Uploads the updated history artifact for 90 days.

The existing workflow concurrency group cancels older runs for the same branch/ref. Branch-specific artifact names prevent pull-request and main history from mixing. Artifact history is retention-bound. A dedicated reporting branch or GitHub Pages deployment can provide longer retention if repository settings permit it.

## Analytics layer

The Python collector parses Allure result JSON and Allure history JSONL. It calculates:

- Pass, failure, broken, skipped, and unknown counts.
- Pass/failure percentages and execution duration.
- API/UI execution comparison.
- Test-category distribution.
- Slowest tests.
- Test stability and historical flaky candidates.
- Failure-category analysis.

Flaky candidates require at least two historical executions and evidence of alternating status, repeated failure, or significant duration variation. A single execution is never called flaky.

## Unavailable metrics

The report explicitly marks unavailable metrics:

- Jenkins history requires `JENKINS_URL` and `JENKINS_JOB`.
- Code coverage requires instrumented source and a coverage report.
- Functional and UI workflow coverage require formal inventories.
- SAST, DAST, secret scanning, container scanning, and optional security tools require configured scan artifacts.
- GitHub Actions pipeline history requires available workflow artifacts.

## Validation

Run:

```sh
npm run typecheck
npm run test:mock-ci
npm run allure:generate
npm run test:metrics
```

The Allure Report 3 HTML is available at `allure-report/local/index.html`. The Python analytics JSON is available at `metrics/reports/metrics.json`.
