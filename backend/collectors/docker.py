"""Docker container monitoring, stats, logs, and safe lifecycle controls."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import threading
import time
from typing import Any

from backend.config import DEMO_MODE, ENABLE_SERVICE_ACTIONS
from backend.demo import demo_docker_containers

CONTAINER_ID_RE = re.compile(r"^[A-Za-z0-9._-]{2,64}$")
_DOCKER = shutil.which("docker")
_CACHE_TTL_S = 6.0
_cache_lock = threading.Lock()
_cache_ts = 0.0
_cache_payload: dict[str, Any] | None = None


def invalidate_docker_cache() -> None:
    global _cache_ts
    with _cache_lock:
        _cache_ts = 0.0


def _parse_pct(raw: str) -> float:
    try:
        return round(float(raw.strip().rstrip("%")), 1)
    except ValueError:
        return 0.0


def list_containers(force: bool = False) -> dict[str, Any]:
    global _cache_ts, _cache_payload
    if DEMO_MODE:
        return {
            "available": True,
            "actions_enabled": ENABLE_SERVICE_ACTIONS,
            "containers": demo_docker_containers(),
            "demo": True,
        }
    now = time.monotonic()
    with _cache_lock:
        if not force and _cache_payload is not None and (now - _cache_ts) < _CACHE_TTL_S:
            return _cache_payload
    if not _DOCKER:
        return {
            "available": False,
            "actions_enabled": False,
            "containers": [],
            "demo": False,
            "message": "Docker CLI not installed on this host",
        }
    try:
        ps = subprocess.run(
            [_DOCKER, "ps", "-a", "--format", "{{json .}}"],
            capture_output=True,
            text=True,
            timeout=4,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return {
            "available": False,
            "actions_enabled": False,
            "containers": [],
            "demo": False,
            "message": str(exc),
        }
    if ps.returncode != 0:
        return {
            "available": False,
            "actions_enabled": False,
            "containers": [],
            "demo": False,
            "message": (ps.stderr or "Docker daemon unavailable").strip(),
        }

    stats_map: dict[str, dict[str, Any]] = {}
    try:
        st = subprocess.run(
            [_DOCKER, "stats", "--no-stream", "--format", "{{json .}}"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if st.returncode == 0:
            for line in st.stdout.splitlines():
                if not line.strip():
                    continue
                try:
                    item = json.loads(line)
                    cid = str(item.get("ID", ""))[:12]
                    stats_map[cid] = {
                        "cpu_pct": _parse_pct(item.get("CPUPerc", "0%")),
                        "mem_usage": item.get("MemUsage", ""),
                        "mem_pct": _parse_pct(item.get("MemPerc", "0%")),
                    }
                except ValueError:
                    pass
    except (OSError, subprocess.SubprocessError):
        pass

    containers: list[dict[str, Any]] = []
    for line in ps.stdout.splitlines():
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        cid = str(row.get("ID", ""))[:12]
        st_info = stats_map.get(cid, {})
        containers.append(
            {
                "id": cid,
                "name": row.get("Names", cid),
                "image": row.get("Image", ""),
                "state": (row.get("State") or "unknown").lower(),
                "status": row.get("Status", ""),
                "ports": row.get("Ports", ""),
                "cpu_pct": st_info.get("cpu_pct", 0.0),
                "mem_usage": st_info.get("mem_usage", "0 B / 0 B"),
                "mem_pct": st_info.get("mem_pct", 0.0),
            }
        )
    containers.sort(key=lambda c: (0 if c["state"] == "running" else 1, c["name"]))
    result = {
        "available": True,
        "actions_enabled": ENABLE_SERVICE_ACTIONS,
        "containers": containers,
        "demo": False,
    }
    with _cache_lock:
        _cache_payload = result
        _cache_ts = time.monotonic()
    return result


def container_action(container_id: str, action: str) -> tuple[int, dict[str, Any]]:
    if action not in ("start", "stop", "restart"):
        return 400, {"ok": False, "error": "Unsupported container action"}
    if not CONTAINER_ID_RE.match(container_id):
        return 400, {"ok": False, "error": "Invalid container identifier"}
    if not ENABLE_SERVICE_ACTIONS:
        return 403, {"ok": False, "error": "Container actions disabled"}
    if DEMO_MODE:
        return 200, {"ok": True, "id": container_id, "action": action, "demo": True}
    if not _DOCKER:
        return 501, {"ok": False, "error": "Docker CLI not available"}
    try:
        proc = subprocess.run(
            [_DOCKER, action, container_id],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return 500, {"ok": False, "error": str(exc)}
    if proc.returncode != 0:
        return 500, {"ok": False, "error": (proc.stderr or proc.stdout or "Docker action failed").strip()}
    invalidate_docker_cache()
    return 200, {"ok": True, "id": container_id, "action": action}


def container_logs(container_id: str, tail: int = 100) -> tuple[int, dict[str, Any]]:
    if not CONTAINER_ID_RE.match(container_id):
        return 400, {"error": "Invalid container identifier"}
    tail = max(10, min(400, tail))
    if DEMO_MODE:
        return 200, {
            "id": container_id,
            "lines": [
                f"[demo] container={container_id} initialized successfully",
                "[demo] listening on configured container port",
                "[demo] healthcheck status=healthy (0ms)",
                "[demo] serving homelab requests normally",
            ],
            "demo": True,
        }
    if not _DOCKER:
        return 501, {"error": "Docker CLI not available"}
    try:
        proc = subprocess.run(
            [_DOCKER, "logs", "--tail", str(tail), "--timestamps", container_id],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return 500, {"error": str(exc)}
    combined = (proc.stdout + "\n" + proc.stderr).strip()
    return 200, {"id": container_id, "lines": combined.splitlines()[-tail:], "demo": False}
