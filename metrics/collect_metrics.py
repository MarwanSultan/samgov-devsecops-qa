from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys

if __package__:
    from .allure_parser import calculate_allure_analytics, parse_allure_history, parse_allure_results
    from .dashboard_generator import generate_execution_summary
    from .jenkins_metrics import collect_jenkins_metrics
    from .junit_parser import JUnitParseError
    from .linkedin_export import (
        create_dashboard_png,
        create_linkedin_png,
        create_linkedin_report_png,
    )
    from .metrics_calculator import aggregate_junit_reports, coverage_metrics
    from .security_metrics import parse_npm_audit
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from metrics.allure_parser import calculate_allure_analytics, parse_allure_history, parse_allure_results
    from metrics.dashboard_generator import generate_execution_summary
    from metrics.jenkins_metrics import collect_jenkins_metrics
    from metrics.junit_parser import JUnitParseError
    from metrics.linkedin_export import (
        create_dashboard_png,
        create_linkedin_png,
        create_linkedin_report_png,
    )
    from metrics.metrics_calculator import aggregate_junit_reports, coverage_metrics
    from metrics.security_metrics import parse_npm_audit


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _select_junit_paths(workspace: Path, explicit: list[str], globs: list[str]) -> list[Path]:
    if explicit:
        paths = []
        for value in explicit:
            path = Path(value)
            paths.append(path if path.is_absolute() else workspace / path)
        return paths
    if globs:
        paths = []
        for pattern in globs:
            paths.extend(workspace.glob(pattern))
        return sorted(set(paths))

    local = workspace / "reports" / "local-junit.xml"
    if local.exists():
        return [local]
    candidates = sorted(
        (workspace / "reports").glob("*-junit.xml"),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    return candidates[:1]


def _select_allure_paths(workspace: Path, explicit: list[str]) -> list[Path]:
    if explicit:
        return [
            (Path(value) if Path(value).is_absolute() else workspace / value)
            for value in explicit
        ]
    local = workspace / "allure-results" / "local"
    return [local] if local.is_dir() else []


def _load_history(path: Path) -> list[dict]:
    if not path.exists():
        return []
    history = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            history.append(json.loads(line))
        except json.JSONDecodeError as error:
            raise ValueError(f"Invalid history JSON at {path}:{line_number}: {error}") from error
    return history


def _persist_history(path: Path, entry: dict, run_id: str | None) -> None:
    history = _load_history(path)
    if run_id and any(item.get("run_id") == run_id for item in history):
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(entry, sort_keys=True) + "\n")


def _history_summary(history: list[dict]) -> dict:
    prior = history[-10:]
    return {
        "available": bool(prior),
        "builds": prior,
        "trends": {
            "test_pass_rate": [
                {
                    "generated_at": item.get("generated_at"),
                    "value": item.get("tests", {}).get("pass_rate"),
                }
                for item in prior
            ],
            "test_failures": [
                {
                    "generated_at": item.get("generated_at"),
                    "value": item.get("tests", {}).get("failed"),
                }
                for item in prior
            ],
        },
    }


def _architecture() -> dict:
    return {
        "current_ci": "GitHub Actions",
        "jenkins": "HISTORICAL_ONLY",
        "docker": "IMPLEMENTED",
        "parallel_execution": {
            "playwright_fully_parallel": True,
            "ci_workers": 1,
            "api_ui_parallel_in_current_workflow": False,
        },
        "reporting": ["JUnit XML", "Playwright HTML", "Allure"],
        "supported_execution_environments": ["mock", "alpha", "prod"],
        "test_categories": ["positive", "negative", "boundary", "parameterized", "ui"],
    }


def _csv_rows(metrics: dict) -> list[list[str]]:
    tests = metrics["tests"]
    api = metrics["api"]
    ui = metrics["ui"]
    security = metrics["security"]
    return [
        ["metric", "value"],
        ["total_tests", tests["total"]],
        ["passed_tests", tests["passed"]],
        ["failed_tests", tests["failed"]],
        ["skipped_tests", tests["skipped"]],
        ["pass_rate_percent", tests["pass_rate"]],
        ["failure_rate_percent", tests["failure_rate"]],
        ["skip_rate_percent", tests["skip_rate"]],
        ["test_duration_ms", tests["duration_ms"]],
        ["api_total", api["total"]],
        ["api_passed", api["passed"]],
        ["api_duration_ms", api["duration_ms"]],
        ["ui_total", ui["total"]],
        ["ui_passed", ui["passed"]],
        ["ui_duration_ms", ui["duration_ms"]],
        ["npm_audit_status", security["npm_audit"]["status"]],
        ["npm_audit_total_vulnerabilities", security["npm_audit"]["vulnerabilities"]["total"] if security["npm_audit"]["vulnerabilities"] else ""],
        ["security_gate_status", security["security_gate_status"]],
    ]


def collect_metrics(
    workspace: Path | str,
    junit_paths: list[Path | str],
    audit_path: Path | str,
    history_path: Path | str,
    jenkins_url: str | None,
    jenkins_job: str | None,
    jenkins_user: str | None,
    jenkins_token: str | None,
    run_id: str | None,
    persist_history: bool = True,
    allure_paths: list[Path | str] | None = None,
    allure_history_path: Path | str | None = None,
) -> dict:
    workspace = Path(workspace)
    errors = []
    warnings = []
    parsed_paths = []
    for path in junit_paths:
        try:
            parsed_paths.append(Path(path))
        except TypeError as error:
            errors.append(str(error))

    if not parsed_paths:
        errors.append("No JUnit report was selected")
        junit_metrics = {
            "tests": {
                "total": 0,
                "passed": 0,
                "failed": 0,
                "skipped": 0,
                "executed": 0,
                "pass_rate": None,
                "failure_rate": None,
                "skip_rate": None,
                "duration_ms": None,
            },
            "api": {
                "total": 0,
                "passed": 0,
                "failed": 0,
                "skipped": 0,
                "executed": 0,
                "pass_rate": None,
                "failure_rate": None,
                "skip_rate": None,
                "duration_ms": None,
            },
            "ui": {
                "total": 0,
                "passed": 0,
                "failed": 0,
                "skipped": 0,
                "executed": 0,
                "pass_rate": None,
                "failure_rate": None,
                "skip_rate": None,
                "duration_ms": None,
            },
            "test_distribution": {},
            "duplicate_test_keys": [],
            "report_paths": [],
        }
    else:
        try:
            junit_metrics = aggregate_junit_reports(parsed_paths)
        except JUnitParseError as error:
            errors.append(str(error))
            raise

    audit = parse_npm_audit(audit_path)
    if audit["npm_audit"]["status"] != "SUCCESS":
        warnings.append(audit["npm_audit"]["error"] or audit["npm_audit"]["status"])

    jenkins = collect_jenkins_metrics(
        jenkins_url, jenkins_job, jenkins_user, jenkins_token
    )
    selected_allure_paths = allure_paths or [workspace / "allure-results" / "local"]
    allure_results = parse_allure_results(selected_allure_paths)
    selected_allure_history = (
        Path(allure_history_path)
        if allure_history_path is not None
        else workspace / "allure-history" / "history.jsonl"
    )
    allure_history = parse_allure_history(selected_allure_history)
    allure = calculate_allure_analytics(allure_results, allure_history)
    if not allure_results:
        warnings.append("Allure result files are unavailable")
    generated_at = _utc_now()
    metrics = {
        "schema_version": 1,
        "generated_at": generated_at,
        "tests": junit_metrics["tests"],
        "api": junit_metrics["api"],
        "ui": junit_metrics["ui"],
        "test_distribution": junit_metrics["test_distribution"],
        "allure": allure,
        "coverage": coverage_metrics(workspace),
        "security": audit,
        "jenkins": jenkins,
        "architecture": _architecture(),
        "source_evidence": {
            "junit": junit_metrics["report_paths"],
            "audit": str(audit_path),
            "allure": [str(path) for path in selected_allure_paths],
            "allure_history": str(selected_allure_history),
        },
        "validation": {
            "errors": errors,
            "warnings": warnings,
            "duplicate_test_keys": junit_metrics["duplicate_test_keys"],
        },
    }

    history_path = Path(history_path)
    history = _load_history(history_path)
    metrics["history"] = _history_summary(history)
    if persist_history:
        entry = {
            "run_id": run_id,
            "generated_at": generated_at,
            "tests": metrics["tests"],
            "jenkins": jenkins,
            "security": audit,
        }
        _persist_history(history_path, entry, run_id)
    return metrics


def write_outputs(metrics: dict, output_dir: Path | str) -> None:
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "metrics.json").write_text(
        json.dumps(metrics, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )

    import csv

    with (output_dir / "metrics.csv").open("w", newline="", encoding="utf-8") as stream:
        csv.writer(stream).writerows(_csv_rows(metrics))
    generate_execution_summary(metrics, output_dir / "execution_summary.html")
    create_linkedin_png(metrics, output_dir / "linkedin_dashboard.png")
    create_linkedin_report_png(metrics, output_dir / "linkedin-report.png")
    create_dashboard_png(metrics, output_dir / "dashboard-report.png")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Collect evidence-based QA metrics")
    parser.add_argument("--workspace", default=".")
    parser.add_argument("--junit", action="append", default=[], help="JUnit report path; repeat for multiple reports")
    parser.add_argument("--junit-glob", action="append", default=[], help="JUnit report glob relative to workspace")
    parser.add_argument("--allure-results", action="append", default=[], help="Allure results directory; repeat for multiple directories")
    parser.add_argument("--allure-history", default="allure-history/history.jsonl")
    parser.add_argument("--audit-report", default="reports/dashboard/npm-audit.json")
    parser.add_argument("--output-dir", default="metrics/reports")
    parser.add_argument("--history-file", default="metrics/reports/history.jsonl")
    parser.add_argument("--run-id")
    parser.add_argument("--jenkins-url", default=os.environ.get("JENKINS_URL"))
    parser.add_argument("--jenkins-job", default=os.environ.get("JENKINS_JOB"))
    parser.add_argument("--jenkins-user", default=os.environ.get("JENKINS_USER"))
    parser.add_argument("--jenkins-token", default=os.environ.get("JENKINS_TOKEN"))
    parser.add_argument("--no-persist-history", action="store_true")
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args(argv)

    workspace = Path(args.workspace).resolve()
    junit_paths = _select_junit_paths(workspace, args.junit, args.junit_glob)
    allure_paths = _select_allure_paths(workspace, args.allure_results)
    audit_path = workspace / args.audit_report
    history_path = workspace / args.history_file
    output_dir = workspace / args.output_dir

    try:
        metrics = collect_metrics(
            workspace,
            junit_paths,
            audit_path,
            history_path,
            args.jenkins_url,
            args.jenkins_job,
            args.jenkins_user,
            args.jenkins_token,
            args.run_id,
            persist_history=not args.no_persist_history,
            allure_paths=allure_paths,
            allure_history_path=workspace / args.allure_history,
        )
        write_outputs(metrics, output_dir)
    except (JUnitParseError, ValueError, OSError) as error:
        parser.exit(2, f"metrics collection failed: {error}\n")

    print(
        f"Collected {metrics['tests']['total']} tests "
        f"({metrics['tests']['passed']} passed, {metrics['tests']['failed']} failed)"
    )
    if args.strict and metrics["validation"]["errors"]:
        parser.exit(2, "strict validation failed: " + "; ".join(metrics["validation"]["errors"]) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
