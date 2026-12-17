from __future__ import annotations

from html import escape
from pathlib import Path


def _metric_value(value: float | int | None, suffix: str = "") -> str:
    if value is None:
        return "N/A"
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return f"{value}{suffix}"


def _duration(value_ms: float | None) -> str:
    if value_ms is None:
        return "N/A"
    return f"{value_ms / 1000:.3f} sec"


def _card(title: str, value: str, detail: str) -> str:
    return (
        '<article class="card">'
        f'<div class="label">{escape(title)}</div>'
        f'<div class="value">{escape(value)}</div>'
        f'<div class="detail">{escape(detail)}</div>'
        "</article>"
    )


def _bar(label: str, value: float | int | None, maximum: float | int = 100) -> str:
    if value is None:
        width = 0
        display = "N/A"
    else:
        width = max(0, min(100, (float(value) / maximum) * 100))
        display = str(value)
    return (
        '<div class="bar-row">'
        f'<span>{escape(label)}</span>'
        '<div class="bar"><i style="width:'
        f'{width:.1f}%"></i></div>'
        f'<b>{escape(display)}</b></div>'
    )


def generate_execution_summary(metrics: dict, output_path: Path | str) -> None:
    tests = metrics["tests"]
    api = metrics["api"]
    ui = metrics["ui"]
    security = metrics["security"]
    architecture = metrics["architecture"]
    coverage = metrics["coverage"]
    jenkins = metrics["jenkins"]
    allure = metrics.get("allure", {})
    reliability = allure.get("reliability", {})

    cards = [
        _card("AUTOMATED TESTS", str(tests["total"]), "Discovered in selected JUnit report"),
        _card("PASS RATE", _metric_value(tests["pass_rate"], "%"), "Passed / executed"),
        _card("FAILED", str(tests["failed"]), "Execution failures"),
        _card("SKIPPED", str(tests["skipped"]), "Skipped / discovered"),
        _card("EXECUTION TIME", _duration(tests["duration_ms"]), "JUnit-reported duration"),
        _card("API TESTS", f"{api['passed']}/{api['total']}", "API test cases"),
        _card("UI TESTS", f"{ui['passed']}/{ui['total']}", "UI test cases"),
        _card(
            "DEPENDENCY AUDIT",
            security["npm_audit"]["status"],
            f"{security['npm_audit']['vulnerabilities']['total']} total vulnerabilities"
            if security["npm_audit"]["vulnerabilities"]
            else "Audit counts unavailable",
        ),
        _card("SECURITY GATE", security["security_gate_status"], "npm audit high threshold"),
        _card("CURRENT CI", architecture["current_ci"], "Repository workflow"),
        _card("JENKINS", jenkins["status"], "Live Jenkins history"),
        _card(
            "CODE COVERAGE",
            coverage["code_coverage"]["status"],
            "No coverage instrumentation",
        ),
        _card(
            "ALLURE TESTS",
            str(allure.get("total", 0)),
            "Allure Report 3 result files",
        ),
        _card(
            "ALLURE PASS RATE",
            _metric_value(allure.get("pass_rate"), "%"),
            "Passed / executed",
        ),
        _card(
            "BROKEN",
            str(allure.get("counts", {}).get("broken", 0)),
            "Allure broken results",
        ),
        _card(
            "FLAKY CANDIDATES",
            str(len(reliability.get("flaky_test_candidates", []))),
            "Requires multiple historical executions",
        ),
    ]

    category_bars = "".join(
        _bar(label, value, max(allure.get("categories", {}).values(), default=1))
        for label, value in allure.get("categories", {}).items()
    )
    api = allure.get("api", {})
    ui_allure = allure.get("ui", {})
    api_ui = "".join(
        [
            _bar("API passed", api.get("passed", 0), max(api.get("total", 1), 1)),
            _bar("UI passed", ui_allure.get("passed", 0), max(ui_allure.get("total", 1), 1)),
            _bar("API duration", api.get("duration_ms", 0), max(api.get("duration_ms", 1), ui_allure.get("duration_ms", 1), 1)),
            _bar("UI duration", ui_allure.get("duration_ms", 0), max(api.get("duration_ms", 1), ui_allure.get("duration_ms", 1), 1)),
        ]
    )

    html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SAM.gov DevSecOps QA Metrics</title>
  <style>
    :root {{ color-scheme: dark; --bg:#07111f; --panel:#10243d; --cyan:#32d6d0; --green:#55dfa1; --muted:#9fb3c8; }}
    * {{ box-sizing:border-box; }}
    body {{ margin:0; background:radial-gradient(circle at top right,#173b67,#07111f 55%); color:#eff8ff; font-family:Arial,sans-serif; }}
    main {{ max-width:1180px; margin:auto; padding:48px 28px 64px; }}
    header {{ display:flex; justify-content:space-between; gap:32px; align-items:flex-end; border-bottom:1px solid #31516f; padding-bottom:24px; }}
    h1 {{ margin:8px 0 0; font-size:42px; }}
    .eyebrow {{ color:var(--cyan); letter-spacing:.16em; font-size:12px; font-weight:700; }}
    .timestamp {{ color:var(--muted); font-size:13px; text-align:right; }}
    .grid {{ display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; margin-top:28px; }}
    .card {{ background:linear-gradient(145deg,#153452,#0d2037); border:1px solid #31516f; border-radius:14px; padding:20px; min-height:128px; }}
    .label {{ color:var(--muted); font-size:11px; letter-spacing:.12em; font-weight:700; }}
    .value {{ color:var(--green); font-size:30px; font-weight:800; margin-top:12px; }}
    .detail {{ color:var(--muted); font-size:12px; margin-top:8px; }}
    .bar-row {{ display:grid; grid-template-columns:150px 1fr 80px; align-items:center; gap:12px; margin:14px 0; }}
    .bar {{ height:10px; background:#1a3857; border-radius:99px; overflow:hidden; }}
    .bar i {{ display:block; height:100%; background:linear-gradient(90deg,var(--cyan),var(--green)); }}
    .bar-row b {{ text-align:right; color:var(--green); }}
    section {{ margin-top:34px; background:#0d2037; border:1px solid #31516f; border-radius:14px; padding:24px; }}
    h2 {{ margin:0 0 14px; font-size:18px; }}
    ul {{ margin:0; padding-left:20px; color:#c6d5e3; line-height:1.8; }}
    code {{ color:var(--cyan); }}
    @media (max-width:760px) {{ .grid {{ grid-template-columns:repeat(2,minmax(0,1fr)); }} header {{ display:block; }} .timestamp {{ text-align:left; margin-top:16px; }} }}
  </style>
</head>
<body>
<main>
  <header>
    <div><div class="eyebrow">EXECUTIVE QA / DEVSECOPS SNAPSHOT</div><h1>SAM.gov Automation Metrics</h1></div>
    <div class="timestamp">Generated<br>{escape(metrics["generated_at"])}</div>
  </header>
  <div class="grid">{''.join(cards)}</div>
  <section>
    <h2>Allure test execution analytics</h2>
    <div class="bar-row"><span>Passed</span><div class="bar"><i style="width:{allure.get('pass_rate') or 0}%"></i></div><b>{allure.get('counts', {}).get('passed', 0)}</b></div>
    <div class="bar-row"><span>Failed</span><div class="bar"><i style="width:{allure.get('failure_rate') or 0}%"></i></div><b>{allure.get('counts', {}).get('failed', 0)}</b></div>
    <div class="bar-row"><span>Broken</span><div class="bar"><i style="width:0%"></i></div><b>{allure.get('counts', {}).get('broken', 0)}</b></div>
    <div class="bar-row"><span>Skipped</span><div class="bar"><i style="width:0%"></i></div><b>{allure.get('counts', {}).get('skipped', 0)}</b></div>
    <div class="bar-row"><span>Unknown</span><div class="bar"><i style="width:0%"></i></div><b>{allure.get('counts', {}).get('unknown', 0)}</b></div>
  </section>
  <section><h2>API versus UI execution</h2>{api_ui}</section>
  <section><h2>Test category distribution</h2>{category_bars or '<p>No Allure category data is available.</p>'}</section>
  <section><h2>Reliability and failure analysis</h2>
    <p>History available: <b>{'YES' if reliability.get('history_available') else 'NO'}</b></p>
    <p>Flaky-test percentage: <b>{_metric_value(reliability.get('flaky_test_percentage'), '%')}</b></p>
    <p>Current failures: <b>{len(allure.get('failure_analysis', []))}</b></p>
  </section>
  <section>
    <h2>Evidence and limitations</h2>
    <ul>
      <li>JUnit source: <code>{escape(', '.join(metrics["source_evidence"]["junit"]))}</code></li>
      <li>Security source: <code>{escape(metrics["source_evidence"]["audit"])}</code></li>
      <li>API endpoint coverage is limited to <code>SamApiClient</code> methods and is not application code coverage.</li>
      <li>Functional and UI workflow coverage are unavailable because no formal requirement/workflow inventory exists.</li>
      <li>Code coverage is unavailable because coverage instrumentation and reports are not configured.</li>
      <li>Jenkins history is not inferred; live access is required for pipeline metrics.</li>
    </ul>
  </section>
</main>
</body>
</html>
"""
    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(html, encoding="utf-8")
