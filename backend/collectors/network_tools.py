"""Homelab utilities: Wake-on-LAN, HTTP service reachability, ping probe, safe power."""

from __future__ import annotations

import asyncio
import os
import platform
import re
import socket
import subprocess
import time
from typing import Any

import httpx

from backend.config import DEMO_MODE, ENABLE_POWER_ACTIONS

MAC_RE = re.compile(r"^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$")
HOST_RE = re.compile(r"^[A-Za-z0-9.-]{1,128}$")
_BM_CACHE_TTL_S = 25.0
_bm_cache_ts = 0.0
_bm_cache_data: dict[str, dict[str, Any]] = {}


def invalidate_bookmark_status_cache() -> None:
    global _bm_cache_ts
    _bm_cache_ts = 0.0


def send_wol(mac: str, broadcast: str = "255.255.255.255", port: int = 9) -> tuple[bool, str]:
    clean = mac.strip()
    if not MAC_RE.match(clean):
        return False, "Invalid MAC address format (expected AA:BB:CC:DD:EE:FF)"
    mac_bytes = bytes.fromhex(clean.replace(":", "").replace("-", ""))
    magic = b"\xff" * 6 + mac_bytes * 16
    if DEMO_MODE:
        return True, f"Demo WoL magic packet dispatched to {clean.upper()} via {broadcast}:{port}"
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.sendto(magic, (broadcast, port))
        return True, f"Magic packet sent to {clean.upper()} ({broadcast}:{port})"
    except OSError as exc:
        return False, str(exc)


async def probe_bookmark(url: str) -> dict[str, Any]:
    if DEMO_MODE:
        # Deterministic realistic latencies in demo mode
        lat = 4 + (sum(ord(c) for c in url) % 28)
        return {"online": True, "status": 200, "latency_ms": lat}
    started = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=2.5, follow_redirects=True, verify=False) as client:
            resp = await client.get(url)
            ms = int(round((time.monotonic() - started) * 1000))
            return {"online": resp.status_code < 500, "status": resp.status_code, "latency_ms": ms}
    except Exception as exc:
        return {"online": False, "status": None, "latency_ms": None, "error": str(exc)}


async def probe_bookmarks(bookmarks: list[dict[str, Any]], force: bool = False) -> dict[str, dict[str, Any]]:
    global _bm_cache_ts, _bm_cache_data
    now = time.monotonic()
    ids = {b["id"] for b in bookmarks}
    if (
        not force
        and _bm_cache_data
        and (now - _bm_cache_ts) < _BM_CACHE_TTL_S
        and ids.issubset(_bm_cache_data.keys())
    ):
        return {k: _bm_cache_data[k] for k in ids}
    tasks = [probe_bookmark(b["url"]) for b in bookmarks]
    results = await asyncio.gather(*tasks, return_exceptions=True)
    out: dict[str, dict[str, Any]] = {}
    for bm, res in zip(bookmarks, results):
        if isinstance(res, dict):
            out[bm["id"]] = res
        else:
            out[bm["id"]] = {"online": False, "status": None, "latency_ms": None}
    _bm_cache_data = out
    _bm_cache_ts = time.monotonic()
    return out


def ping_host(host: str) -> dict[str, Any]:
    target = host.strip()
    if not HOST_RE.match(target):
        return {"ok": False, "host": target, "error": "Invalid hostname or IP address"}
    if DEMO_MODE:
        return {
            "ok": True,
            "host": target,
            "latency_ms": round(1.8 + (len(target) % 7) * 0.6, 2),
            "output": f"PING {target}: 56 data bytes\n64 bytes from {target}: icmp_seq=0 ttl=64 time=2.14 ms\n1 packets transmitted, 1 received, 0% packet loss",
            "demo": True,
        }
    count_flag = "-c"
    timeout_flag = "-W" if platform.system() == "Linux" else "-t"
    try:
        proc = subprocess.run(
            ["ping", count_flag, "2", timeout_flag, "2", target],
            capture_output=True,
            text=True,
            timeout=6,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return {"ok": False, "host": target, "error": str(exc)}

    out = (proc.stdout or proc.stderr or "").strip()
    match = re.search(r"time[=<]([0-9.]+)\s*ms", out)
    latency = round(float(match.group(1)), 2) if match else None
    return {
        "ok": proc.returncode == 0,
        "host": target,
        "latency_ms": latency,
        "output": out,
        "demo": False,
    }


def trigger_power_action(action: str, confirm: bool) -> tuple[int, dict[str, Any]]:
    if not confirm:
        return 400, {"ok": False, "error": "Confirmation required"}
    if not ENABLE_POWER_ACTIONS:
        return 403, {
            "ok": False,
            "error": "Power actions are disabled by default. Set ENABLE_POWER_ACTIONS=1 to allow reboot/shutdown.",
        }
    if DEMO_MODE:
        return 200, {"ok": True, "message": f"Demo mode: simulated system {action}", "demo": True}
    cmd_action = "reboot" if action == "reboot" else "poweroff"
    cmd = (
        ["systemctl", cmd_action]
        if os.geteuid() == 0
        else ["sudo", "-n", "systemctl", cmd_action]
    )
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=10, check=False)
    except (OSError, subprocess.SubprocessError) as exc:
        return 500, {"ok": False, "error": str(exc)}
    if proc.returncode != 0:
        return 500, {"ok": False, "error": (proc.stderr or "Power action failed").strip()}
    return 200, {"ok": True, "message": f"System {action} initiated"}
