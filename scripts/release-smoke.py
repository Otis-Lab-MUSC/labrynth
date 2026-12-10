#!/usr/bin/env python3
"""Smoke-test an unpacked LabrynthCLI release bundle on the machine it runs on.

Starts the bundle's own backend (the frozen ``REACHER_RUN_BACKEND`` trampoline),
then checks: the CLI selftest, ``/health``, one simulator session from connect
to a timed stop with behavior events, a zip export, and an update check on the
prerelease channel that must reach the release feed. Stdlib only, so it runs on
a bare GitHub runner.

Usage (from the repo root):
    python3 -I scripts/release-smoke.py --bundle LabrynthCLI

Exit 0 = every check passed, 1 = a check failed.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from http import HTTPStatus
from pathlib import Path

# Arm the simulated rig for FR: right lever, cue, pump, lick (cli/reacher_tables.py).
ARM_CODES = (1001, 301, 401, 501)
SUCCESS = (HTTPStatus.OK, HTTPStatus.CREATED)
RESULTS: list[bool] = []
LOGGER = logging.getLogger("release-smoke")


def check(name: str, ok: bool, detail: object = "") -> bool:
    """Print one PASS/FAIL line and record the outcome."""
    RESULTS.append(ok)
    LOGGER.info("%s  %s | %s", "PASS" if ok else "FAIL", name, str(detail)[:300])
    return ok


def field(body: object, key: str) -> object:
    """Return ``body[key]`` when the body is a JSON object, else None."""
    return body.get(key) if isinstance(body, dict) else None


class Api:
    """Minimal JSON client for the local backend."""

    def __init__(self, port: int) -> None:
        """Point the client at the backend on ``port``; the key is set once it exists."""
        self.base = f"http://127.0.0.1:{port}"
        self.key = ""

    def call(self, method: str, path: str, body: object | None = None, timeout: float = 120) -> tuple[int, object]:
        """Send one request; return (status, parsed body). Status 0 means no response."""
        data = json.dumps(body).encode() if body is not None else None
        headers = {"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"}
        req = urllib.request.Request(self.base + path, method=method, data=data, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                code, text = resp.status, resp.read().decode()
        except urllib.error.HTTPError as err:
            code, text = err.code, err.read().decode()
        except OSError as err:
            return 0, repr(err)
        try:
            return code, json.loads(text)
        except ValueError:
            return code, text

    def wait_up(self, timeout: float) -> bool:
        """Poll ``/health`` until it answers or the timeout passes."""
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.call("GET", "/health", timeout=3)[0] in SUCCESS:
                return True
            time.sleep(1)
        return False

    def wait_state(self, sid: str, want: str, timeout: float) -> str | None:
        """Poll the session until it reaches ``want``; return the last state seen."""
        deadline = time.monotonic() + timeout
        state = None
        while time.monotonic() < deadline:
            code, body = self.call("GET", f"/api/sessions/{sid}")
            state = field(body, "state") if code in SUCCESS else None
            if state == want:
                break
            time.sleep(0.5)
        return state if isinstance(state, str) else None


def read_api_key(timeout: float) -> str:
    """Return the key the backend writes on first start, waiting for the file."""
    path = Path.home() / ".reacher" / "api_key"
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if path.is_file() and path.read_text().strip():
            return path.read_text().strip()
        time.sleep(1)
    return ""


def start_backend(exe: Path, port: int, log: Path) -> subprocess.Popen[bytes]:
    """Launch the bundle as a headless backend, logging to ``log``."""
    env = dict(os.environ, REACHER_RUN_BACKEND="1", REACHER_NO_BROWSER="1", REACHER_PORT=str(port))
    with log.open("wb") as out:
        return subprocess.Popen([str(exe)], env=env, stdout=out, stderr=subprocess.STDOUT)


def run_session(api: Api, export_dir: Path, seconds: int) -> None:
    """Run one FR simulator session to a timed stop and export it as a zip."""
    code, body = api.call("POST", "/api/sessions", {"port": "SIMULATOR", "paradigm": "fr"})
    sid = str(field(body, "session_id") or "")
    if not check("create simulator session", code in SUCCESS and bool(sid), body):
        return
    check("connect", api.call("POST", f"/api/serial/{sid}/connect")[0] in SUCCESS)
    arm = [api.call("POST", f"/api/hardware/{sid}/command", {"code": c})[0] for c in ARM_CODES]
    check("arm", all(c in SUCCESS for c in arm), arm)
    limit = {"type": "Time", "time_limit": seconds, "delay": 0}
    check("time limit", api.call("POST", f"/api/program/{sid}/limit", limit)[0] in SUCCESS)
    check("start", api.call("POST", f"/api/program/{sid}/start")[0] in SUCCESS)
    state = api.wait_state(sid, "stopped", seconds + 60)
    check("stops at its time limit", state == "stopped", state)
    code, body = api.call("GET", f"/api/data/{sid}/behavior")
    data = field(body, "data") if code in SUCCESS else None
    events = data if isinstance(data, list) else []
    check("behavior events recorded", len(events) > 0, f"{len(events)} events")
    export_zip(api, sid, export_dir)
    api.call("DELETE", f"/api/sessions/{sid}")


def export_zip(api: Api, sid: str, export_dir: Path) -> None:
    """Export the session as a zip and check it holds the behavior CSV."""
    cfg = {"filename": "release_smoke", "destination": str(export_dir)}
    code, body = api.call("POST", f"/api/file/{sid}/config", cfg)
    check("export config", code in SUCCESS, f"{code} {body}")
    code, body = api.call("POST", f"/api/file/{sid}/export/zip", {"session_name": "release_smoke"}, timeout=300)
    zips = sorted(export_dir.rglob("release_smoke*.zip"))
    if not check("export zip", code in SUCCESS and bool(zips), zips[-1].name if zips else f"{code} {body}"):
        return
    with zipfile.ZipFile(zips[-1]) as archive:
        names = archive.namelist()
    check("zip holds behavior_events.csv", any(n.endswith("behavior_events.csv") for n in names), names)


def check_update(api: Api) -> None:
    """Ask for an update offer on the prerelease channel; it must read the release feed.

    The CLI does not export the Labrynth app version to its backend, so
    ``currentVersion`` here is reacher's; only the feed round trip is checked.
    """
    code, body = api.call("GET", "/api/update/info?channel=prerelease", timeout=60)
    check("update check reads the release feed", code in SUCCESS and bool(field(body, "latestVersion")), body)


def smoke(exe: Path, port: int, seconds: int, work: Path) -> None:
    """Run every check against a backend started from ``exe``."""
    selftest = subprocess.run([str(exe), "--selftest"], check=False, capture_output=True, text=True, timeout=120)
    check("CLI selftest", "selftest OK" in selftest.stdout, (selftest.stdout + selftest.stderr).strip()[-300:])
    log = work / "backend.log"
    proc = start_backend(exe, port, log)
    try:
        api = Api(port)
        if not check("backend answers /health", api.wait_up(120), f"port {port}"):
            return
        api.key = read_api_key(60)
        if not check("API key written", bool(api.key)):
            return
        LOGGER.info("health: %s", api.call("GET", "/health")[1])
        # The backend refuses export destinations outside the home directory.
        with tempfile.TemporaryDirectory(dir=Path.home(), prefix="release-smoke-") as export_dir:
            run_session(api, Path(export_dir), seconds)
        check_update(api)
        check("backend still running", proc.poll() is None, proc.returncode)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            proc.kill()
        if not all(RESULTS):
            LOGGER.info("--- backend log (tail) ---\n%s", log.read_text(errors="replace")[-4000:])


def main() -> int:
    """Parse arguments, run the smoke checks, and return the exit code."""
    logging.basicConfig(level=logging.INFO, format="%(message)s", stream=sys.stdout)
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--bundle", type=Path, required=True, help="unpacked LabrynthCLI directory")
    parser.add_argument("--port", type=int, default=6229)
    parser.add_argument("--seconds", type=int, default=20, help="simulator session length")
    args = parser.parse_args()
    exe = args.bundle / ("LabrynthCLI.exe" if os.name == "nt" else "LabrynthCLI")
    if not check("bundle executable present", exe.is_file(), exe):
        return 1
    with tempfile.TemporaryDirectory() as work:
        smoke(exe.resolve(), args.port, args.seconds, Path(work))
    LOGGER.info("TOTAL %d of %d passed", sum(RESULTS), len(RESULTS))
    return 0 if all(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())
