from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re
import xml.etree.ElementTree as ET


class JUnitParseError(ValueError):
    """Raised when a JUnit report cannot be safely parsed."""


@dataclass(frozen=True)
class TestCase:
    name: str
    classname: str
    status: str
    duration_ms: float


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _duration(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return max(0.0, number * 1000.0)


def _testcase_status(element: ET.Element) -> str:
    children = {_local_name(child.tag) for child in element}
    if "failure" in children or "error" in children:
        return "failed"
    if "skipped" in children:
        return "skipped"
    return "passed"


def parse_junit(path: Path | str) -> dict:
    report_path = Path(path)
    try:
        xml = report_path.read_text(encoding="utf-8")
    except OSError as error:
        raise JUnitParseError(f"Could not read {report_path}: {error}") from error

    if not xml.strip():
        raise JUnitParseError(f"JUnit report is empty: {report_path}")
    if re.search(r"<!DOCTYPE|<!ENTITY", xml, re.IGNORECASE):
        raise JUnitParseError(f"JUnit report contains a DTD or entity declaration: {report_path}")

    try:
        root = ET.fromstring(xml)
    except ET.ParseError as error:
        raise JUnitParseError(f"JUnit XML is malformed: {report_path}: {error}") from error

    if _local_name(root.tag) not in {"testsuite", "testsuites"}:
        raise JUnitParseError(f"JUnit report has an unsupported root: {report_path}")

    cases: list[TestCase] = []
    for element in root.iter():
        if _local_name(element.tag) != "testcase":
            continue
        cases.append(
            TestCase(
                name=element.get("name", "Unnamed test"),
                classname=element.get("classname", ""),
                status=_testcase_status(element),
                duration_ms=_duration(element.get("time")) or 0.0,
            )
        )

    root_duration = _duration(root.get("time"))
    duration_ms = root_duration if root_duration is not None else sum(
        case.duration_ms for case in cases
    )

    keys: dict[str, int] = {}
    for case in cases:
        key = f"{case.classname}::{case.name}"
        keys[key] = keys.get(key, 0) + 1

    return {
        "path": str(report_path),
        "cases": cases,
        "duration_ms": duration_ms,
        "duplicate_test_keys": [key for key, count in keys.items() if count > 1],
    }
