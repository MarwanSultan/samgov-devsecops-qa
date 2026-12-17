from __future__ import annotations

from pathlib import Path
import json
import math


def _label_map(result: dict) -> dict[str, str]:
    labels = {}
    for label in result.get("labels", []):
        if isinstance(label, dict) and isinstance(label.get("name"), str):
            labels[label["name"]] = str(label.get("value", ""))
    return labels


def _parameter_map(result: dict) -> dict[str, str]:
    parameters = {}
    for parameter in result.get("parameters", []):
        if isinstance(parameter, dict) and isinstance(parameter.get("name"), str):
            parameters[parameter["name"]] = str(parameter.get("value", ""))
    return parameters


def parse_allure_results(directories: list[Path | str]) -> list[dict]:
    results = []
    for directory in directories:
        directory = Path(directory)
        if not directory.is_dir():
            continue
        for path in sorted(directory.glob("*-result.json")):
            try:
                document = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(document, dict):
                continue
            start = document.get("start")
            stop = document.get("stop")
            duration = (
                max(0, stop - start)
                if isinstance(start, (int, float)) and isinstance(stop, (int, float))
                else None
            )
            labels = _label_map(document)
            parameters = _parameter_map(document)
            results.append(
                {
                    "name": str(document.get("name", "Unnamed test")),
                    "full_name": str(document.get("fullName", document.get("name", "Unnamed test"))),
                    "status": str(document.get("status", "unknown")).lower(),
                    "duration_ms": duration,
                    "labels": labels,
                    "parameters": parameters,
                    "attachments": [
                        str(item.get("name", ""))
                        for item in document.get("attachments", [])
                        if isinstance(item, dict)
                    ],
                    "steps": [
                        str(item.get("name", ""))
                        for item in document.get("steps", [])
                        if isinstance(item, dict)
                    ],
                }
            )
    return results


def parse_allure_history(path: Path | str) -> dict[str, list[dict]]:
    history_path = Path(path)
    history: dict[str, list[dict]] = {}
    if not history_path.exists():
        return history
    try:
        lines = history_path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return history

    for line in lines:
        if not line.strip():
            continue
        try:
            document = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(document, dict):
            continue
        timestamp = document.get("timestamp")
        test_results = document.get("testResults")
        if not isinstance(test_results, dict):
            continue
        for result in test_results.values():
            if not isinstance(result, dict):
                continue
            key = str(result.get("fullName") or result.get("name") or "Unnamed test")
            history.setdefault(key, []).append(
                {
                    "timestamp": timestamp,
                    "status": str(result.get("status", "unknown")).lower(),
                    "duration_ms": result.get("duration"),
                    "flaky": bool(result.get("flaky", False)),
                }
            )
    for entries in history.values():
        entries.sort(key=lambda item: item.get("timestamp") or 0)
    return history


def _percentage(numerator: int | float, denominator: int | float) -> float | None:
    if denominator <= 0:
        return None
    return round((numerator / denominator) * 1000) / 10


def _mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def _stddev(values: list[float]) -> float:
    if len(values) < 2:
        return 0.0
    mean = sum(values) / len(values)
    return math.sqrt(sum((value - mean) ** 2 for value in values) / len(values))


def calculate_allure_analytics(
    current: list[dict],
    history: dict[str, list[dict]],
) -> dict:
    status_counts = {
        "passed": 0,
        "failed": 0,
        "broken": 0,
        "skipped": 0,
        "unknown": 0,
    }
    category_counts = {}
    api_results = []
    ui_results = []
    failures = []
    durations = []

    for result in current:
        status = result["status"]
        if status not in status_counts:
            status_counts["unknown"] += 1
        else:
            status_counts[status] += 1
        category = result["labels"].get("test_category", "unclassified")
        category_counts[category] = category_counts.get(category, 0) + 1
        if result["labels"].get("test_type") == "api":
            api_results.append(result)
        elif result["labels"].get("test_type") == "ui":
            ui_results.append(result)
        if result["duration_ms"] is not None:
            durations.append(float(result["duration_ms"]))
        if status in {"failed", "broken"}:
            failures.append(
                {
                    "name": result["name"],
                    "status": status,
                    "failure_category": result["labels"].get("failure_category", "unclassified"),
                    "api_endpoint": result["labels"].get("api_endpoint"),
                    "ui_workflow": result["labels"].get("ui_workflow"),
                }
            )

    executed = status_counts["passed"] + status_counts["failed"] + status_counts["broken"]
    flaky = []
    stability = []
    for name, entries in history.items():
        if len(entries) < 2:
            continue
        statuses = [entry["status"] for entry in entries]
        passed = sum(status == "passed" for status in statuses)
        stability.append(
            {
                "name": name,
                "executions": len(entries),
                "passed": passed,
                "stability_percent": _percentage(passed, len(entries)),
            }
        )
        alternating = any(
            statuses[index] != statuses[index - 1]
            for index in range(1, len(statuses))
        )
        repeated_failures = any(
            statuses[index] == statuses[index - 1] == "failed"
            for index in range(1, len(statuses))
        )
        duration_values = [
            float(entry["duration_ms"])
            for entry in entries
            if isinstance(entry.get("duration_ms"), (int, float))
        ]
        duration_variation = (
            _stddev(duration_values) / _mean(duration_values)
            if len(duration_values) >= 3 and _mean(duration_values)
            else 0.0
        )
        if alternating or repeated_failures or duration_variation >= 0.5:
            flaky.append(
                {
                    "name": name,
                    "executions": len(entries),
                    "alternating": alternating,
                    "repeated_failures": repeated_failures,
                    "duration_variation": round(duration_variation, 3),
                }
            )

    def group_metrics(results: list[dict]) -> dict:
        counts = {"passed": 0, "failed": 0, "broken": 0, "skipped": 0, "unknown": 0}
        group_durations = []
        for result in results:
            status = result["status"]
            counts[status if status in counts else "unknown"] += 1
            if result["duration_ms"] is not None:
                group_durations.append(float(result["duration_ms"]))
        group_executed = counts["passed"] + counts["failed"] + counts["broken"]
        return {
            "total": len(results),
            "passed": counts["passed"],
            "failed": counts["failed"],
            "broken": counts["broken"],
            "skipped": counts["skipped"],
            "unknown": counts["unknown"],
            "pass_rate": _percentage(counts["passed"], group_executed),
            "duration_ms": sum(group_durations),
        }

    slowest = sorted(
        (
            {
                "name": result["name"],
                "duration_ms": result["duration_ms"],
                "test_type": result["labels"].get("test_type"),
            }
            for result in current
            if result["duration_ms"] is not None
        ),
        key=lambda item: item["duration_ms"],
        reverse=True,
    )[:10]

    return {
        "status": "AVAILABLE" if current else "NO_RESULTS",
        "total": len(current),
        "counts": status_counts,
        "pass_rate": _percentage(status_counts["passed"], executed),
        "failure_rate": _percentage(
            status_counts["failed"] + status_counts["broken"], executed
        ),
        "duration_ms": sum(durations),
        "average_duration_ms": _mean(durations),
        "slowest_tests": slowest,
        "categories": category_counts,
        "api": group_metrics(api_results),
        "ui": group_metrics(ui_results),
        "failure_analysis": failures,
        "reliability": {
            "history_available": bool(history),
            "flaky_test_candidates": flaky,
            "flaky_test_percentage": _percentage(
                len(flaky),
                len(stability),
            ),
            "test_stability": stability,
        },
    }
