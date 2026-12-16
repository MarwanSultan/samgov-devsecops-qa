import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { chromium } from "@playwright/test";
import { generateDashboard } from "./generate.mjs";

function junit(classname, name) {
  return `<testsuites tests="1" time="0.25"><testsuite name="suite"><testcase name="${name}" classname="${classname}" time="0.25"/></testsuite></testsuites>`;
}

test("renders build, API/UI metrics, report status, and unavailable history", async (t) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "samgov-dashboard-render-"));
  const output = path.join(workspace, "reports", "dashboard");
  await mkdir(path.join(workspace, "reports"), { recursive: true });
  await mkdir(path.join(output, "stages"), { recursive: true });
  await writeFile(path.join(workspace, "reports", "api-42-junit.xml"), junit("api/positive.spec.ts", "API pass"));
  await writeFile(path.join(workspace, "reports", "ui-42-junit.xml"), junit("ui/search.spec.ts", "UI pass"));
  await writeFile(
    path.join(output, "npm-audit.json"),
    JSON.stringify({ metadata: { vulnerabilities: { total: 0 } } })
  );
  for (const id of ["typescript", "security-audit"]) {
    await writeFile(
      path.join(output, "stages", `${id}.json`),
      JSON.stringify({ id, name: id, status: "SUCCESS", durationMs: 200 })
    );
  }

  const dashboardData = await generateDashboard({
    workspace,
    env: {
      BUILD_NUMBER: "42",
      BUILD_URL: "https://github.com/MarwanSultan/samgov-devsecops-qa/actions/runs/42",
      DASHBOARD_BUILD_STATUS: "SUCCESS",
      DASHBOARD_EXPECTED_SUITES: "api,ui",
      DASHBOARD_STRICT: "true",
      RESOLVED_TARGET_ENV: "mock",
      RESOLVED_TEST_SUITE: "regression"
    }
  });
  assert.equal(dashboardData.validation.valid, true);

  const mimeTypes = {
    ".css": "text/css",
    ".html": "text/html",
    ".js": "text/javascript",
    ".json": "application/json"
  };
  const server = createServer(async (request, response) => {
    const requestedName = path.basename(new URL(request.url, "http://localhost").pathname) || "index.html";
    if (!["index.html", "dashboard.css", "dashboard.js", "dashboard.json"].includes(requestedName)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const body = await readFile(path.join(output, requestedName));
      response.writeHead(200, { "content-type": mimeTypes[path.extname(requestedName)] });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(workspace, { recursive: true, force: true });
  });

  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${address.port}/`);
  await page.waitForFunction(() => document.getElementById("total-tests")?.textContent === "2");
  assert.equal(await page.locator("#build-status").textContent(), "SUCCESS");
  assert.equal(await page.locator("#passed-tests").textContent(), "2");
  assert.equal(await page.locator("#api-total").textContent(), "1");
  assert.equal(await page.locator("#ui-total").textContent(), "1");
  assert.equal(await page.locator("#audit-status").textContent(), "SUCCESS");
  assert.equal(await page.locator("#actions-link").getAttribute("href"), "https://github.com/MarwanSultan/samgov-devsecops-qa/actions/runs/42");
  assert.equal(await page.locator("#artifacts-link").getAttribute("href"), "https://github.com/MarwanSultan/samgov-devsecops-qa/actions/runs/42");
  assert.equal(await page.locator("#history-empty").isVisible(), true);
});
