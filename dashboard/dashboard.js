const statusClass = (status) => `status-${String(status || "UNKNOWN").toLowerCase().replace(/[^a-z0-9_-]/g, "_")}`;

function setText(id, value) {
  document.getElementById(id).textContent = value === null || value === undefined || value === ""
    ? "Not available"
    : String(value);
}

function formatDuration(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return "Not available";
  const totalSeconds = Math.round(milliseconds / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function formatRate(rate) {
  return Number.isFinite(rate) ? `${rate.toFixed(1)}%` : "Not available";
}

function setBadge(element, status) {
  element.textContent = status || "Not recorded";
  element.className = `status-badge ${statusClass(status)}`;
}

function setLink(id, url, label) {
  const link = document.getElementById(id);
  if (!url || !/^https?:\/\//i.test(url)) {
    link.hidden = true;
    return;
  }
  link.href = url;
  link.textContent = label;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.hidden = false;
}

function renderGroup(groupName, group) {
  const prefix = groupName.toLowerCase();
  setBadge(document.getElementById(`${prefix}-status`), group.status);
  setText(`${prefix}-report-path`, group.expected ? group.reportPath : "Not selected for this run");

  const metrics = group.metrics;
  for (const key of ["total", "passed", "failed", "skipped"]) {
    setText(`${prefix}-${key}`, metrics?.[key]);
  }
  setText(`${prefix}-duration`, metrics ? formatDuration(metrics.durationMs) : null);
}

function renderStageList(stages) {
  const list = document.getElementById("stage-list");
  for (const stage of stages) {
    const item = document.createElement("li");
    item.className = "stage-item";

    const name = document.createElement("span");
    name.className = "stage-name";
    name.textContent = stage.name;

    const status = document.createElement("span");
    status.className = `status-badge stage-state ${statusClass(stage.status)}`;
    status.textContent = stage.status.replaceAll("_", " ");

    const duration = document.createElement("span");
    duration.className = "stage-time";
    duration.textContent = formatDuration(stage.durationMs);

    item.append(name, status, duration);
    list.append(item);
  }
}

function renderAudit(audit) {
  const badge = document.getElementById("audit-status");
  setBadge(badge, audit.status);

  if (audit.vulnerabilities) {
    const values = ["critical", "high", "moderate", "low", "info"]
      .map((severity) => `${severity}: ${audit.vulnerabilities[severity]}`)
      .join(" · ");
    setText("audit-counts", `${audit.vulnerabilities.total} total — ${values}`);
  } else {
    setText("audit-counts", "Audit counts unavailable; no result is inferred.");
  }

  const error = document.getElementById("audit-error");
  if (audit.error) {
    error.textContent = audit.error;
    error.hidden = false;
  }
}

function appendSvgElement(parent, name, attributes, text = null) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text !== null) element.textContent = String(text);
  parent.append(element);
  return element;
}

function renderTrend(containerId, points, { suffix = "", maxValue = null, percent = false } = {}) {
  const container = document.getElementById(containerId);
  const usable = points.filter((point) => Number.isFinite(point.value));
  if (usable.length < 2) {
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = "Not enough historical points to plot a trend.";
    container.append(note);
    return;
  }

  const width = 480;
  const height = 170;
  const left = 34;
  const right = 12;
  const top = 14;
  const bottom = 32;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const largest = maxValue ?? Math.max(...usable.map((point) => point.value), 1);
  const scaleMax = largest === 0 ? 1 : largest;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("trend-chart");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    usable.map((point) => `Build ${point.buildNumber}: ${point.value}${suffix}`).join(", ")
  );

  for (let row = 0; row < 4; row += 1) {
    const y = top + (chartHeight * row) / 3;
    appendSvgElement(svg, "line", { x1: left, y1: y, x2: width - right, y2: y, class: "chart-grid" });
    const value = scaleMax * (1 - row / 3);
    const label = percent ? `${Math.round(value)}%` : `${Math.round(value)}${suffix}`;
    appendSvgElement(svg, "text", { x: left - 6, y: y + 3, "text-anchor": "end", class: "chart-label" }, label);
  }

  const coordinates = usable.map((point, index) => {
    const x = usable.length === 1 ? left : left + (chartWidth * index) / (usable.length - 1);
    const y = top + chartHeight * (1 - point.value / scaleMax);
    return { x, y, point };
  });
  appendSvgElement(svg, "polyline", {
    points: coordinates.map(({ x, y }) => `${x},${y}`).join(" "),
    class: "chart-line"
  });

  const labelStep = Math.max(1, Math.ceil(coordinates.length / 5));
  coordinates.forEach(({ x, y, point }, index) => {
    appendSvgElement(svg, "circle", { cx: x, cy: y, r: 4, class: "chart-point" });
    if (index % labelStep === 0 || index === coordinates.length - 1) {
      appendSvgElement(svg, "text", {
        x,
        y: height - 8,
        "text-anchor": "middle",
        class: "chart-label"
      }, `#${point.buildNumber}`);
    }
  });

  container.append(svg);
}

function renderHistory(history) {
  if (!history.available) {
    document.getElementById("history-empty").hidden = false;
    document.getElementById("trend-grid").hidden = true;
    return;
  }

  setText("history-caption", `Showing up to ${history.builds.length + 1} archived builds; aborted or unknown builds are excluded from success-rate denominator.`);
  renderTrend("trend-success", history.trends.successRate, { maxValue: 100, percent: true });
  renderTrend("trend-pass", history.trends.testPassRate, { maxValue: 100, percent: true });
  renderTrend("trend-failures", history.trends.testFailures, { suffix: " tests" });
  renderTrend("trend-duration", history.trends.buildDuration.map((point) => ({
    ...point,
    value: point.value === null ? null : point.value / 1000
  })), { suffix: "s" });
}

function render(data) {
  const build = data.build;
  setBadge(document.getElementById("build-status"), build.status);
  setBadge(document.getElementById("quality-status"), data.quality.status);
  setText(
    "build-subtitle",
    `Build ${build.number ?? "local"} · ${build.branch ?? "branch unavailable"} · ${build.commitSha?.slice(0, 12) ?? "commit unavailable"}`
  );
  setText("build-number", build.number);
  setText("build-duration", formatDuration(build.durationMs));
  setText("build-timestamp", build.timestamp ? new Date(build.timestamp).toLocaleString() : null);
  setText("build-branch", build.branch);
  setText("build-commit", build.commitSha);
  setText("build-trigger", build.trigger);
  setText("target-environment", build.targetEnvironment);
  setText("test-suite", build.testSuite);
  setText("test-status-note", `Build status: ${build.status}. Test status is summarized separately from the Jenkins build result.`);

  setText("total-tests", data.tests.total);
  setText("passed-tests", data.tests.passed);
  setText("failed-tests", data.tests.failed);
  setText("skipped-tests", data.tests.skipped);
  setText("pass-rate", `${formatRate(data.tests.passRate)} pass rate`);
  setText("failure-rate", `${formatRate(data.tests.failureRate)} failure rate`);

  renderGroup("API", data.groups.api);
  renderGroup("UI", data.groups.ui);
  renderStageList(data.stages);
  setBadge(document.getElementById("typecheck-status"), data.security.typecheck.status);
  setBadge(document.getElementById("sast-status"), data.security.sast.status);
  setBadge(document.getElementById("dast-status"), data.security.dast.status);
  renderAudit(data.security.npmAudit);

  const errors = document.getElementById("dashboard-error");
  if (data.validation.errors.length) {
    errors.textContent = `Report validation failed: ${data.validation.errors.join("; ")}`;
    errors.hidden = false;
  }
  const warnings = document.getElementById("dashboard-warnings");
  if (data.warnings.length) {
    warnings.textContent = data.warnings.join(" · ");
    warnings.hidden = false;
  }

  setLink("jenkins-link", data.links.jenkinsBuild, "Jenkins build");
  setLink("allure-link", data.links.allure, "Allure report");
  setLink("api-report-link", data.links.apiPlaywright, "API Playwright report");
  setLink("ui-report-link", data.links.uiPlaywright, "UI Playwright report");
  setText("generated-at", `Dashboard generated ${new Date(data.generatedAt).toLocaleString()}`);
  renderHistory(data.history);
}

async function loadDashboard() {
  try {
    const response = await fetch("./dashboard.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`Dashboard data request failed (${response.status})`);
    render(await response.json());
  } catch (error) {
    const element = document.getElementById("dashboard-error");
    element.textContent = `Dashboard data could not be loaded: ${error.message}`;
    element.hidden = false;
  }
}

loadDashboard();
