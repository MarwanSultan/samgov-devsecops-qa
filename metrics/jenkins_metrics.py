from __future__ import annotations

import base64
import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

from .metrics_calculator import percentage


def _job_url(jenkins_url: str, job: str) -> str:
    job_path = "/job/".join(quote(part, safe="") for part in job.split("/"))
    return f"{jenkins_url.rstrip('/')}/job/{job_path}/api/json"


def parse_jenkins_builds(builds: list[dict]) -> dict:
    terminal = []
    for build in builds:
        result = str(build.get("result") or "").upper()
        if result in {"SUCCESS", "FAILURE", "ABORTED", "UNSTABLE"}:
            terminal.append(build)

    successful = sum(build.get("result") == "SUCCESS" for build in terminal)
    failed = sum(build.get("result") == "FAILURE" for build in terminal)
    aborted = sum(build.get("result") == "ABORTED" for build in terminal)
    unstable = sum(build.get("result") == "UNSTABLE" for build in terminal)
    durations = [
        float(build["duration"])
        for build in terminal
        if isinstance(build.get("duration"), (int, float))
        and build["duration"] >= 0
    ]
    history = sorted(
        (
            {
                "number": build.get("number"),
                "status": build.get("result"),
                "duration_ms": build.get("duration"),
                "timestamp": build.get("timestamp"),
                "url": build.get("url"),
            }
            for build in terminal
        ),
        key=lambda item: item["number"] if isinstance(item["number"], int) else -1,
    )
    return {
        "status": "AVAILABLE",
        "total_pipeline_executions": len(terminal),
        "successful_builds": successful,
        "failed_builds": failed,
        "aborted_builds": aborted,
        "unstable_builds": unstable,
        "pipeline_success_rate": percentage(successful, len(terminal)),
        "average_build_duration_ms": round(sum(durations) / len(durations), 2)
        if durations
        else None,
        "history": history,
    }


def collect_jenkins_metrics(
    jenkins_url: str | None,
    job: str | None,
    user: str | None = None,
    token: str | None = None,
) -> dict:
    if not jenkins_url or not job:
        return {
            "status": "NOT_CONFIGURED",
            "available": False,
            "reason": "JENKINS_URL and JENKINS_JOB are not configured.",
            "total_pipeline_executions": None,
            "successful_builds": None,
            "failed_builds": None,
            "aborted_builds": None,
            "pipeline_success_rate": None,
            "average_build_duration_ms": None,
            "history": [],
        }

    request = Request(
        f"{_job_url(jenkins_url, job)}?tree=builds[number,result,timestamp,duration,url]",
        headers={"Accept": "application/json"},
    )
    if user and token:
        credentials = base64.b64encode(f"{user}:{token}".encode()).decode()
        request.add_header("Authorization", f"Basic {credentials}")

    try:
        with urlopen(request, timeout=15) as response:
            document = json.loads(response.read().decode("utf-8"))
    except OSError as error:
        return {
            "status": "ERROR",
            "available": False,
            "reason": f"Jenkins API request failed: {error}",
            "total_pipeline_executions": None,
            "successful_builds": None,
            "failed_builds": None,
            "aborted_builds": None,
            "pipeline_success_rate": None,
            "average_build_duration_ms": None,
            "history": [],
        }
    except json.JSONDecodeError as error:
        return {
            "status": "ERROR",
            "available": False,
            "reason": f"Jenkins API returned invalid JSON: {error}",
            "total_pipeline_executions": None,
            "successful_builds": None,
            "failed_builds": None,
            "aborted_builds": None,
            "pipeline_success_rate": None,
            "average_build_duration_ms": None,
            "history": [],
        }

    builds = document.get("builds", [])
    if not isinstance(builds, list):
        return {
            "status": "ERROR",
            "available": False,
            "reason": "Jenkins API response does not contain a builds list.",
            "total_pipeline_executions": None,
            "successful_builds": None,
            "failed_builds": None,
            "aborted_builds": None,
            "pipeline_success_rate": None,
            "average_build_duration_ms": None,
            "history": [],
        }
    metrics = parse_jenkins_builds(builds)
    metrics["available"] = True
    metrics["reason"] = None
    return metrics
