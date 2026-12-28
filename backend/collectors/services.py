"""Systemd service telemetry, safe allowlisted lifecycle controls, and journald logs."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from typing import Any

from backend.config import DEMO_MODE, ENABLE_SERVICE_ACTIONS, config_store
from backend.demo import demo_service_logs, demo_services

UNIT_NAME_RE = re.compile(r"^[A-Za-z0-9@._-]+\.service$")
_SYSTEMCTL = shutil.which("systemctl")
_JOURNALCTL = shutil.which("journalctl")


def _allowed_units() -> list[str]:
    cfg = config_store.get()
    units = cfg.get("tracked_services") or []
    return [u for u in units if isinstance(u, str) and UNIT_NAME_RE.match(u)]


def _inspect_unit(unit: str) -> dict[str, Any]:
    info: dict[str, Any] = {
        "unit": unit,
        "description": unit.replace(".service", ""),
        "active": "unknown",
        "sub": "unknown",
        "pid": None,
        "memory_bytes": 0,
        "restarts": 0,
        "since": None,
        "available": False,
    }
    if not _SYSTEMCTL:
        return info
    try:
        proc = subprocess.run(
            [
                _SYSTEMCTL,
                "show",
                unit,
                "--no-pager",
                "-p",
                "LoadState,Description,ActiveState,SubState,MainPID,MemoryCurrent,NRestarts,ActiveEnterTimestamp",
            ],
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return info
    if proc.returncode != 0:
        return info

    load_state = ""
    for line in proc.stdout.splitlines():
        if "=" not in line:
            continue
        key, val = line.split("=", 1)
        val = val.strip()
        if key == "LoadState":
            load_state = val
        elif key == "Description" and val:
            info["description"] = val
        elif key == "ActiveState":
            info["active"] = val or "unknown"
        elif key == "SubState":
            info["sub"] = val or "unknown"
        elif key == "MainPID":
            try:
                pid = int(val)
                info["pid"] = pid if pid > 0 else None
            except ValueError:
                pass
        elif key == "MemoryCurrent":
            try:
                mem = int(val)
                if 0 <= mem < (1 << 50):
                    info["memory_bytes"] = mem
            except ValueError:
                pass
        elif key == "NRestarts":
            try:
                info["restarts"] = int(val)
            except ValueError:
                pass
        elif key == "ActiveEnterTimestamp" and val:
            info["since"] = val

    info["available"] = load_state == "loaded"
    return info


def list_services() -> dict[str, Any]:
    if DEMO_MODE:
        return {
            "available": True,
            "actions_enabled": ENABLE_SERVICE_ACTIONS,
            "services": demo_services(),
            "demo": True,
        }
    if not _SYSTEMCTL:
        return {
            "available": False,
            "actions_enabled": False,
            "services": [],
            "demo": False,
        }
    units = _allowed_units()
    results = [_inspect_unit(u) for u in units]
    # Keep installed/loaded services first
    results.sort(key=lambda s: (0 if s["available"] else 1, 0 if s["active"] == "active" else 1, s["unit"]))
    return {
        "available": True,
        "actions_enabled": ENABLE_SERVICE_ACTIONS,
        "services": results,
        "demo": False,
    }


def service_action(unit: str, action: str) -> tuple[int, dict[str, Any]]:
    if action not in ("start", "stop", "restart"):
        return 400, {"ok": False, "error": "Unsupported action"}
    if not UNIT_NAME_RE.match(unit) or unit not in _allowed_units():
        return 403, {"ok": False, "error": f"Unit '{unit}' is not in tracked_services allowlist"}
    if not ENABLE_SERVICE_ACTIONS:
        return 403, {"ok": False, "error": "Service actions are disabled (ENABLE_SERVICE_ACTIONS=0)"}
    if DEMO_MODE:
        return 200, {"ok": True, "unit": unit, "action": action, "demo": True}
    if not _SYSTEMCTL:
        return 501, {"ok": False, "error": "systemctl not found on this host"}

    cmd = (
        [_SYSTEMCTL, action, unit]
        if os.geteuid() == 0
        else ["sudo", "-n", _SYSTEMCTL, action, unit]
    )
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)
    except (OSError, subprocess.SubprocessError) as exc:
        return 500, {"ok": False, "error": str(exc)}
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or f"systemctl {action} failed").strip()
        return 500, {"ok": False, "error": err}
    return 200, {"ok": True, "unit": unit, "action": action, "service": _inspect_unit(unit)}


def read_service_logs(unit: str, lines: int = 100) -> tuple[int, dict[str, Any]]:
    if not UNIT_NAME_RE.match(unit):
        return 400, {"error": "Invalid systemd unit name"}
    lines = max(10, min(500, lines))
    if DEMO_MODE:
        return 200, {"unit": unit, "lines": demo_service_logs(unit), "demo": True}
    if not _JOURNALCTL:
        return 501, {"error": "journalctl not available on this host"}
    try:
        proc = subprocess.run(
            [_JOURNALCTL, "-u", unit, "-n", str(lines), "--no-pager", "-o", "short"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return 500, {"error": str(exc)}
    if proc.returncode != 0:
        return 500, {"error": (proc.stderr or "Failed to read logs").strip()}
    return 200, {"unit": unit, "lines": proc.stdout.splitlines(), "demo": False}
