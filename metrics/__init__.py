"""Evidence-based QA metrics collection for the SAM.gov test framework."""

from .metrics_calculator import aggregate_junit_reports

__all__ = ["aggregate_junit_reports"]
