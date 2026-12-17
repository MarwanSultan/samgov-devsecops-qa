from __future__ import annotations

from pathlib import Path
import re

from .junit_parser import TestCase, parse_junit


def percentage(numerator: int | float, denominator: int | float) -> float | None:
    if denominator <= 0:
        return None
    return round((numerator / denominator) * 1000) / 10


def metrics_for_cases(cases: list[TestCase], duration_ms: float | None = None) -> dict:
    passed = sum(case.status == "passed" for case in cases)
    failed = sum(case.status == "failed" for case in cases)
    skipped = sum(case.status == "skipped" for case in cases)
    total = len(cases)
    executed = passed + failed
    return {
        "total": total,
        "passed": passed,
        "failed": failed,
        "skipped": skipped,
        "executed": executed,
        "pass_rate": percentage(passed, executed),
        "failure_rate": percentage(failed, executed),
        "skip_rate": percentage(skipped, total),
        "duration_ms": duration_ms,
    }


def _case_category(case: TestCase) -> str:
    source = f"{case.classname} {case.name}".lower()
    if "@ui" in source or source.startswith("ui/"):
        return "ui"
    if "@param" in source or "parameterized api" in source:
        return "parameterized"
    if "@boundary" in source or "boundary" in source:
        return "boundary"
    if "@negative" in source or "negative" in source:
        return "negative"
    if "@positive" in source or "positive" in source:
        return "positive"
    return "unclassified"


def _case_group(case: TestCase) -> str | None:
    source = f"{case.classname} {case.name}".lower()
    if source.startswith("api/") or "@api" in source:
        return "api"
    if source.startswith("ui/") or "@ui" in source:
        return "ui"
    return None


def aggregate_junit_reports(paths: list[Path | str]) -> dict:
    parsed = [parse_junit(path) for path in paths]
    cases = [case for report in parsed for case in report["cases"]]
    api_cases = [case for case in cases if _case_group(case) == "api"]
    ui_cases = [case for case in cases if _case_group(case) == "ui"]

    distribution = {
        "positive": 0,
        "negative": 0,
        "boundary": 0,
        "parameterized": 0,
        "ui": 0,
        "unclassified": 0,
    }
    for case in cases:
        distribution[_case_category(case)] += 1

    duplicate_keys = sorted(
        {key for report in parsed for key in report["duplicate_test_keys"]}
    )
    return {
        "tests": metrics_for_cases(cases, sum(report["duration_ms"] for report in parsed)),
        "api": metrics_for_cases(
            api_cases, sum(case.duration_ms for case in api_cases)
        ),
        "ui": metrics_for_cases(
            ui_cases, sum(case.duration_ms for case in ui_cases)
        ),
        "test_distribution": distribution,
        "duplicate_test_keys": duplicate_keys,
        "report_paths": [report["path"] for report in parsed],
    }


def coverage_metrics(workspace: Path | str) -> dict:
    workspace = Path(workspace)
    client_path = workspace / "src" / "clients" / "samApiClient.ts"
    test_directory = workspace / "tests"
    client_text = client_path.read_text(encoding="utf-8")
    test_text = "\n".join(
        path.read_text(encoding="utf-8") for path in test_directory.rglob("*.ts")
    )

    inventory = set(re.findall(r"^\s*(search[A-Za-z]+)\(", client_text, re.MULTILINE))
    tested = {
        method
        for method in inventory
        if re.search(rf"\bapiClient\.{method}\s*\(", test_text)
    }
    endpoint_coverage = percentage(len(tested), len(inventory))

    return {
        "functional_test_coverage": {
            "status": "NOT_CALCULATED",
            "reason": "No formal requirements or application feature inventory is available.",
        },
        "api_endpoint_coverage": {
            "status": "CALCULATED",
            "scope": "SamApiClient methods, not application code coverage",
            "inventory": sorted(inventory),
            "tested": sorted(tested),
            "coverage_percent": endpoint_coverage,
        },
        "ui_workflow_coverage": {
            "status": "NOT_CALCULATED",
            "reason": "No formal UI workflow inventory is available.",
        },
        "code_coverage": {
            "status": "NOT_INSTRUMENTED",
            "reason": "No code coverage tool or report is configured.",
            "recommendation": "Add c8 or nyc instrumentation to the Playwright process and publish the coverage report.",
        },
    }
