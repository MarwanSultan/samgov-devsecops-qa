from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest

from metrics.collect_metrics import collect_metrics, write_outputs
from metrics.allure_parser import calculate_allure_analytics, parse_allure_history, parse_allure_results
from metrics.jenkins_metrics import parse_jenkins_builds
from metrics.junit_parser import JUnitParseError, parse_junit
from metrics.metrics_calculator import aggregate_junit_reports, percentage
from metrics.security_metrics import parse_npm_audit


def junit_xml(testcases: str, duration: str = "1.25") -> str:
    return (
        f'<testsuites tests="2" time="{duration}">'
        '<testsuite name="suite">'
        f"{testcases}"
        "</testsuite>"
        "</testsuites>"
    )


class MetricsTests(unittest.TestCase):
    def test_junit_outcomes_and_duplicate_detection(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.xml"
            path.write_text(
                junit_xml(
                    '<testcase name="pass" classname="api/positive.spec.ts" time="0.5"/>'
                    '<testcase name="fail" classname="api/negative.spec.ts" time="0.25">'
                    "<failure/></testcase>"
                    '<testcase name="skip" classname="ui/search.spec.ts" time="0.1">'
                    "<skipped/></testcase>"
                    '<testcase name="pass" classname="api/positive.spec.ts" time="0.5"/>'
                ),
                encoding="utf-8",
            )
            report = parse_junit(path)
            metrics = aggregate_junit_reports([path])

        self.assertEqual(report["duration_ms"], 1250)
        self.assertEqual(metrics["tests"]["passed"], 2)
        self.assertEqual(metrics["tests"]["failed"], 1)
        self.assertEqual(metrics["tests"]["skipped"], 1)
        self.assertEqual(metrics["tests"]["pass_rate"], 66.7)
        self.assertEqual(metrics["tests"]["skip_rate"], 25)
        self.assertEqual(
            metrics["duplicate_test_keys"],
            ["api/positive.spec.ts::pass"],
        )

    def test_invalid_xml_and_zero_denominator(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "invalid.xml"
            path.write_text("<testsuites><testsuite>", encoding="utf-8")
            with self.assertRaises(JUnitParseError):
                parse_junit(path)
        self.assertIsNone(percentage(0, 0))

    def test_audit_report_maps_moderate_to_medium(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "audit.json"
            path.write_text(
                json.dumps(
                    {
                        "metadata": {
                            "vulnerabilities": {
                                "critical": 0,
                                "high": 0,
                                "moderate": 2,
                                "low": 1,
                                "total": 3,
                            }
                        }
                    }
                ),
                encoding="utf-8",
            )
            result = parse_npm_audit(path)
        self.assertEqual(result["npm_audit"]["status"], "SUCCESS")
        self.assertEqual(result["npm_audit"]["vulnerabilities"]["medium"], 2)
        self.assertEqual(result["security_gate_status"], "PASS")

    def test_jenkins_history_counts_terminal_builds(self) -> None:
        result = parse_jenkins_builds(
            [
                {"number": 1, "result": "SUCCESS", "duration": 1000},
                {"number": 2, "result": "FAILURE", "duration": 2000},
                {"number": 3, "result": "ABORTED", "duration": 3000},
                {"number": 4, "result": None, "duration": 4000},
            ]
        )
        self.assertEqual(result["total_pipeline_executions"], 3)
        self.assertEqual(result["successful_builds"], 1)
        self.assertEqual(result["failed_builds"], 1)
        self.assertEqual(result["aborted_builds"], 1)
        self.assertEqual(result["pipeline_success_rate"], 33.3)
        self.assertEqual(result["average_build_duration_ms"], 2000)

    def test_collect_and_write_outputs(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            workspace = Path(directory)
            (workspace / "reports").mkdir()
            (workspace / "reports" / "dashboard").mkdir()
            (workspace / "tests").mkdir()
            (workspace / "src" / "clients").mkdir(parents=True)
            junit = workspace / "reports" / "local-junit.xml"
            audit = workspace / "reports" / "dashboard" / "npm-audit.json"
            history = workspace / "metrics" / "history.jsonl"
            junit.write_text(
                junit_xml(
                    '<testcase name="API pass" classname="api/positive.spec.ts" time="0.5"/>'
                    '<testcase name="UI pass" classname="ui/search.spec.ts" time="0.5"/>'
                ),
                encoding="utf-8",
            )
            audit.write_text(
                json.dumps(
                    {
                        "metadata": {
                            "vulnerabilities": {
                                "critical": 0,
                                "high": 0,
                                "moderate": 0,
                                "low": 0,
                                "total": 0,
                            }
                        }
                    }
                ),
                encoding="utf-8",
            )
            (workspace / "src" / "clients" / "samApiClient.ts").write_text(
                "searchOpportunities() {}\nsearchEntities() {}\n",
                encoding="utf-8",
            )
            (workspace / "tests" / "api.spec.ts").write_text(
                "apiClient.searchOpportunities(); apiClient.searchEntities();",
                encoding="utf-8",
            )

            metrics = collect_metrics(
                workspace,
                [junit],
                audit,
                history,
                None,
                None,
                None,
                None,
                "test-run",
                persist_history=True,
            )
            output = workspace / "metrics" / "reports"
            write_outputs(metrics, output)

            self.assertEqual(metrics["tests"]["total"], 2)
            self.assertEqual(metrics["tests"]["pass_rate"], 100)
            self.assertEqual(metrics["coverage"]["api_endpoint_coverage"]["coverage_percent"], 100)
            self.assertTrue((output / "metrics.json").exists())
            self.assertTrue((output / "metrics.csv").exists())
            self.assertTrue((output / "execution_summary.html").exists())
            png = (output / "linkedin_dashboard.png").read_bytes()
            self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
            self.assertEqual(history.read_text(encoding="utf-8").count("\n"), 1)

    def test_allure_analytics_and_historical_flaky_detection(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            workspace = Path(directory)
            results = workspace / "allure-results"
            results.mkdir()
            (results / "test-result.json").write_text(
                json.dumps(
                    {
                        "name": "API pass",
                        "fullName": "api.spec.ts :: API pass",
                        "status": "passed",
                        "start": 1000,
                        "stop": 1250,
                        "labels": [
                            {"name": "test_type", "value": "api"},
                            {"name": "test_category", "value": "positive"},
                        ],
                        "parameters": [{"name": "api_endpoint", "value": "/test"}],
                    }
                ),
                encoding="utf-8",
            )
            history = workspace / "history.jsonl"
            history.write_text(
                "\n".join(
                    [
                        json.dumps(
                            {
                                "timestamp": 1,
                                "testResults": {
                                    "one": {
                                        "name": "API pass",
                                        "fullName": "api.spec.ts :: API pass",
                                        "status": "passed",
                                        "duration": 250,
                                    }
                                },
                            }
                        ),
                        json.dumps(
                            {
                                "timestamp": 2,
                                "testResults": {
                                    "one": {
                                        "name": "API pass",
                                        "fullName": "api.spec.ts :: API pass",
                                        "status": "failed",
                                        "duration": 250,
                                    }
                                },
                            }
                        ),
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            current = parse_allure_results([results])
            parsed_history = parse_allure_history(history)
            analytics = calculate_allure_analytics(current, parsed_history)

        self.assertEqual(analytics["counts"]["passed"], 1)
        self.assertEqual(analytics["api"]["pass_rate"], 100)
        self.assertEqual(analytics["reliability"]["history_available"], True)
        self.assertEqual(len(analytics["reliability"]["flaky_test_candidates"]), 1)


if __name__ == "__main__":
    unittest.main()
