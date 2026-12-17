from __future__ import annotations

import struct
import zlib
from pathlib import Path


FONT = {
    "A": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "B": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
    "C": ("01111", "10000", "10000", "10000", "10000", "10000", "01111"),
    "D": ("11110", "10001", "10001", "10001", "10001", "10001", "11110"),
    "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "F": ("11111", "10000", "10000", "11110", "10000", "10000", "10000"),
    "G": ("01111", "10000", "10000", "10111", "10001", "10001", "01111"),
    "H": ("10001", "10001", "10001", "11111", "10001", "10001", "10001"),
    "I": ("11111", "00100", "00100", "00100", "00100", "00100", "11111"),
    "J": ("00111", "00010", "00010", "00010", "10010", "10010", "01100"),
    "K": ("10001", "10010", "10100", "11000", "10100", "10010", "10001"),
    "L": ("10000", "10000", "10000", "10000", "10000", "10000", "11111"),
    "M": ("10001", "11011", "10101", "10101", "10001", "10001", "10001"),
    "N": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "O": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "P": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "Q": ("01110", "10001", "10001", "10001", "10101", "10010", "01101"),
    "R": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "S": ("01111", "10000", "10000", "01110", "00001", "00001", "11110"),
    "T": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
    "U": ("10001", "10001", "10001", "10001", "10001", "10001", "01110"),
    "V": ("10001", "10001", "10001", "10001", "10001", "01010", "00100"),
    "W": ("10001", "10001", "10001", "10101", "10101", "10101", "01010"),
    "X": ("10001", "10001", "01010", "00100", "01010", "10001", "10001"),
    "Y": ("10001", "10001", "01010", "00100", "00100", "00100", "00100"),
    "Z": ("11111", "00001", "00010", "00100", "01000", "10000", "11111"),
    "0": ("01110", "10001", "10011", "10101", "11001", "10001", "01110"),
    "1": ("00100", "01100", "00100", "00100", "00100", "00100", "01110"),
    "2": ("01110", "10001", "00001", "00010", "00100", "01000", "11111"),
    "3": ("11110", "00001", "00001", "01110", "00001", "00001", "11110"),
    "4": ("00010", "00110", "01010", "10010", "11111", "00010", "00010"),
    "5": ("11111", "10000", "10000", "11110", "00001", "00001", "11110"),
    "6": ("01110", "10000", "10000", "11110", "10001", "10001", "01110"),
    "7": ("11111", "00001", "00010", "00100", "01000", "01000", "01000"),
    "8": ("01110", "10001", "10001", "01110", "10001", "10001", "01110"),
    "9": ("01110", "10001", "10001", "01111", "00001", "00001", "01110"),
    ".": ("00000", "00000", "00000", "00000", "00000", "00110", "00110"),
    ":": ("00000", "00110", "00110", "00000", "00110", "00110", "00000"),
    "-": ("00000", "00000", "00000", "11111", "00000", "00000", "00000"),
    "/": ("00001", "00010", "00010", "00100", "01000", "01000", "10000"),
    "%": ("11001", "11010", "00010", "00100", "01000", "01011", "10011"),
    "&": ("01100", "10010", "10100", "01000", "10101", "10010", "01101"),
    "|": ("00100", "00100", "00100", "00100", "00100", "00100", "00100"),
    " ": ("00000",) * 7,
}


def _chunk(kind: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + kind
        + data
        + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    )


def _png(width: int, height: int, pixels: bytearray) -> bytes:
    rows = b"".join(
        b"\x00" + bytes(pixels[y * width * 3:(y + 1) * width * 3])
        for y in range(height)
    )
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + _chunk(b"IDAT", zlib.compress(rows, 9))
        + _chunk(b"IEND", b"")
    )


def _set_pixel(pixels: bytearray, width: int, height: int, x: int, y: int, color: tuple[int, int, int]) -> None:
    if 0 <= x < width and 0 <= y < height:
        offset = (y * width + x) * 3
        pixels[offset:offset + 3] = bytes(color)


def _rect(pixels: bytearray, width: int, height: int, x: int, y: int, w: int, h: int, color: tuple[int, int, int]) -> None:
    for py in range(y, min(height, y + h)):
        for px in range(x, min(width, x + w)):
            _set_pixel(pixels, width, height, px, py, color)


def _text(pixels: bytearray, width: int, height: int, text: str, x: int, y: int, scale: int, color: tuple[int, int, int]) -> None:
    cursor = x
    for character in text.upper():
        pattern = FONT.get(character, FONT[" "])
        for row_index, row in enumerate(pattern):
            for column_index, value in enumerate(row):
                if value == "1":
                    _rect(
                        pixels,
                        width,
                        height,
                        cursor + column_index * scale,
                        y + row_index * scale,
                        scale,
                        scale,
                        color,
                    )
        cursor += 6 * scale


def _duration(value_ms: float | None) -> str:
    if value_ms is None:
        return "N/A"
    return f"{value_ms / 1000:.3f} SEC"


def _pass_rate(value: float | None) -> str:
    if value is None:
        return "N/A PASS"
    return f"{value:.1f}% PASS"


def _audit_total(metrics: dict) -> str:
    vulnerabilities = metrics["security"]["npm_audit"]["vulnerabilities"]
    if vulnerabilities is None:
        return "NPM AUDIT: N/A"
    return f"NPM AUDIT: {vulnerabilities['total']} VULNERABILITIES"


def create_linkedin_png(metrics: dict, output_path: Path | str) -> None:
    width, height = 1200, 627
    pixels = bytearray((7, 17, 31) * width * height)
    navy = (7, 17, 31)
    panel = (16, 36, 61)
    cyan = (50, 214, 208)
    green = (85, 223, 161)
    white = (239, 248, 255)
    muted = (159, 179, 200)

    _rect(pixels, width, height, 0, 0, width, 12, cyan)
    _rect(pixels, width, height, 70, 72, 1060, 478, panel)
    _rect(pixels, width, height, 70, 72, 1060, 4, cyan)
    _text(pixels, width, height, "SAM.GOV DEVSECOPS QA", 105, 108, 4, white)
    _text(pixels, width, height, "LOCAL EXECUTION SNAPSHOT", 105, 150, 2, cyan)

    tests = metrics["tests"]
    api = metrics["api"]
    ui = metrics["ui"]
    security = metrics["security"]
    _text(pixels, width, height, f"{tests['total']} TESTS", 105, 210, 4, green)
    _text(pixels, width, height, _pass_rate(tests["pass_rate"]), 420, 210, 4, green)
    _text(pixels, width, height, f"API {api['passed']}/{api['total']}", 105, 285, 3, white)
    _text(pixels, width, height, f"UI {ui['passed']}/{ui['total']}", 420, 285, 3, white)
    _text(pixels, width, height, _duration(tests["duration_ms"]), 710, 285, 3, white)
    _text(pixels, width, height, _audit_total(metrics), 105, 360, 2, green)
    _text(pixels, width, height, "CI: GITHUB ACTIONS", 105, 410, 2, white)
    _text(pixels, width, height, "DOCKER | JUNIT | ALLURE | PLAYWRIGHT", 105, 450, 2, muted)
    _text(pixels, width, height, "JENKINS: NO LIVE ACCESS", 105, 490, 2, muted)
    _text(pixels, width, height, "CODE COVERAGE: NOT INSTRUMENTED", 650, 490, 2, muted)
    _text(pixels, width, height, "EVIDENCE-BASED | NO FABRICATED RESULTS", 105, 540, 2, cyan)

    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(_png(width, height, pixels))


def create_linkedin_report_png(metrics: dict, output_path: Path | str) -> None:
    width, height = 1200, 1500
    pixels = bytearray((7, 17, 31) * width * height)
    panel = (16, 36, 61)
    cyan = (50, 214, 208)
    green = (85, 223, 161)
    white = (239, 248, 255)
    muted = (159, 179, 200)

    _rect(pixels, width, height, 0, 0, width, 14, cyan)
    _rect(pixels, width, height, 70, 90, 1060, 1310, panel)
    _text(pixels, width, height, "ENTERPRISE QA AUTOMATION & DEVSECOPS ANALYTICS", 105, 135, 3, white)
    _text(pixels, width, height, "SAM.GOV AUTOMATED TESTING FRAMEWORK", 105, 185, 2, cyan)

    allure = metrics.get("allure", {})
    api = allure.get("api", {})
    ui = allure.get("ui", {})
    security = metrics["security"]
    jenkins = metrics["jenkins"]
    reliability = allure.get("reliability", {})
    _text(pixels, width, height, f"{allure.get('total', 0)} AUTOMATED TESTS", 105, 260, 4, green)
    _text(pixels, width, height, _pass_rate(allure.get("pass_rate")), 105, 340, 4, green)
    _text(pixels, width, height, f"API {api.get('passed', 0)}/{api.get('total', 0)}", 105, 430, 3, white)
    _text(pixels, width, height, f"UI {ui.get('passed', 0)}/{ui.get('total', 0)}", 480, 430, 3, white)
    _text(pixels, width, height, f"ALLURE 3: {allure.get('status', 'NO_RESULTS')}", 105, 525, 2, cyan)
    _text(pixels, width, height, f"JENKINS: {jenkins.get('status', 'NOT_CONFIGURED')}", 105, 590, 2, muted)
    _text(pixels, width, height, f"SECURITY: {security['security_gate_status']}", 105, 655, 2, muted)
    _text(pixels, width, height, f"HISTORY: {'AVAILABLE' if reliability.get('history_available') else 'NOT AVAILABLE'}", 105, 720, 2, muted)
    _text(pixels, width, height, f"FLAKY CANDIDATES: {len(reliability.get('flaky_test_candidates', []))}", 105, 785, 2, muted)
    _text(pixels, width, height, "PLAYWRIGHT | TYPESCRIPT | DOCKER", 105, 880, 2, white)
    _text(pixels, width, height, "GITHUB ACTIONS | ALLURE REPORT 3", 105, 930, 2, white)
    _text(pixels, width, height, "PYTHON ANALYTICS | JUNIT | HTML", 105, 980, 2, white)
    _text(pixels, width, height, "EVIDENCE-BASED | NO FABRICATED RESULTS", 105, 1080, 2, cyan)
    _text(pixels, width, height, "GITHUB.COM/MARWANSULTAN/SAMGOV-DEVSECOPS-QA", 105, 1240, 2, muted)

    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(_png(width, height, pixels))


def create_dashboard_png(metrics: dict, output_path: Path | str) -> None:
    width, height = 1200, 1500
    pixels = bytearray((7, 17, 31) * width * height)
    panel = (16, 36, 61)
    cyan = (50, 214, 208)
    green = (85, 223, 161)
    white = (239, 248, 255)
    muted = (159, 179, 200)
    allure = metrics.get("allure", {})
    reliability = allure.get("reliability", {})

    _rect(pixels, width, height, 0, 0, width, 14, cyan)
    _rect(pixels, width, height, 70, 90, 1060, 1310, panel)
    _text(pixels, width, height, "ALLURE REPORT 3 EXECUTIVE DASHBOARD", 105, 135, 3, white)
    _text(pixels, width, height, "SAM.GOV QA AUTOMATION ANALYTICS", 105, 185, 2, cyan)
    _text(pixels, width, height, f"{allure.get('total', 0)} TESTS", 105, 270, 4, green)
    _text(pixels, width, height, _pass_rate(allure.get("pass_rate")), 105, 350, 4, green)
    _text(pixels, width, height, f"FAILED: {allure.get('counts', {}).get('failed', 0)}", 105, 440, 3, white)
    _text(pixels, width, height, f"BROKEN: {allure.get('counts', {}).get('broken', 0)}", 480, 440, 3, white)
    _text(pixels, width, height, f"SKIPPED: {allure.get('counts', {}).get('skipped', 0)}", 105, 515, 3, white)
    _text(pixels, width, height, f"UNKNOWN: {allure.get('counts', {}).get('unknown', 0)}", 480, 515, 3, white)
    _text(pixels, width, height, f"FLAKY CANDIDATES: {len(reliability.get('flaky_test_candidates', []))}", 105, 610, 2, muted)
    _text(pixels, width, height, f"HISTORY: {'AVAILABLE' if reliability.get('history_available') else 'NOT AVAILABLE'}", 105, 675, 2, muted)
    _text(pixels, width, height, "CODE COVERAGE: NOT INSTRUMENTED", 105, 740, 2, muted)
    _text(pixels, width, height, "PIPELINE HISTORY: NOT CONFIGURED", 105, 805, 2, muted)
    _text(pixels, width, height, "SECURITY SCANS: NPM AUDIT ONLY", 105, 870, 2, muted)
    _text(pixels, width, height, "ALLURE 3 | PYTHON | HTML | CSS | JAVASCRIPT", 105, 980, 2, white)
    _text(pixels, width, height, "EVIDENCE-BASED EXECUTIVE REPORTING", 105, 1080, 2, cyan)

    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(_png(width, height, pixels))
