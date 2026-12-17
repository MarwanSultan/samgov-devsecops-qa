from __future__ import annotations

from pathlib import Path
import json
import math


def parse_npm_audit(path: Path | str) -> dict:
    audit_path = Path(path)
    try:
        document = json.loads(audit_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return _missing_audit(audit_path)
    except OSError as error:
        return _invalid_audit(audit_path, f"Could not read audit report: {error}")
    except json.JSONDecodeError as error:
        return _invalid_audit(audit_path, f"Invalid JSON: {error}")

    if not isinstance(document, dict):
        return _invalid_audit(audit_path, "Audit report root is not an object")
    reported_error = document.get("error")
    metadata = document.get("metadata")
    if not isinstance(metadata, dict):
        return _invalid_audit(audit_path, "Audit metadata is missing or invalid")
    vulnerabilities = metadata.get("vulnerabilities")
    required = ["critical", "high", "moderate", "low", "total"]
    if not isinstance(vulnerabilities, dict) or any(
        not isinstance(vulnerabilities.get(key), (int, float))
        or isinstance(vulnerabilities.get(key), bool)
        or not math.isfinite(float(vulnerabilities[key]))
        or vulnerabilities[key] < 0
        for key in required
    ):
        return _invalid_audit(audit_path, "Audit vulnerability counts are missing or invalid")

    counts = {
        "critical": int(vulnerabilities["critical"]),
        "high": int(vulnerabilities["high"]),
        "medium": int(vulnerabilities["moderate"]),
        "low": int(vulnerabilities["low"]),
        "total": int(vulnerabilities["total"]),
    }
    if reported_error:
        return _invalid_audit(audit_path, str(reported_error))

    gate_status = "PASS" if counts["critical"] == 0 and counts["high"] == 0 else "FAIL"
    return {
        "npm_audit": {
            "status": "SUCCESS",
            "report_status": "VALID",
            "source": str(audit_path),
            "policy": "npm audit --audit-level=high",
            "vulnerabilities": counts,
            "gate_status": gate_status,
            "error": None,
        },
        "security_controls": {
            "dependency_audit": "IMPLEMENTED",
            "sast": "NOT_CONFIGURED",
            "secret_scanning": "NOT_CONFIGURED",
            "container_image_scanning": "NOT_CONFIGURED",
            "dast": "NOT_CONFIGURED",
        },
        "security_gate_status": gate_status,
    }


def _missing_audit(path: Path) -> dict:
    return {
        "npm_audit": {
            "status": "NOT_AVAILABLE",
            "report_status": "MISSING",
            "source": str(path),
            "policy": "npm audit --audit-level=high",
            "vulnerabilities": None,
            "gate_status": "NOT_AVAILABLE",
            "error": "Audit report is missing",
        },
        "security_controls": {
            "dependency_audit": "IMPLEMENTED",
            "sast": "NOT_CONFIGURED",
            "secret_scanning": "NOT_CONFIGURED",
            "container_image_scanning": "NOT_CONFIGURED",
            "dast": "NOT_CONFIGURED",
        },
        "security_gate_status": "NOT_AVAILABLE",
    }


def _invalid_audit(path: Path, error: str) -> dict:
    result = _missing_audit(path)
    result["npm_audit"]["status"] = "ERROR"
    result["npm_audit"]["report_status"] = "INVALID"
    result["npm_audit"]["error"] = error
    return result
