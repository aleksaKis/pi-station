"""Realistic live telemetry generator for macOS dev / DEMO_MODE previews."""

from __future__ import annotations

import math
import time
from datetime import datetime, timedelta, timezone
from typing import Any

_START_MONO = time.monotonic()
_BOOT_OFFSET_S = 14 * 86400 + 7 * 3600 + 42 * 60


def _wave(t: float, period: float, amp: float, phase: float = 0.0) -> float:
    return math.sin((2.0 * math.pi * t / period) + phase) * amp


def demo_host_snapshot() -> dict[str, Any]:
    now_dt = datetime.now(timezone.utc)
    t = time.monotonic() - _START_MONO

    c0 = max(3.0, min(96.0, 24.0 + _wave(t, 19.0, 14.0, 0.2) + _wave(t, 5.7, 6.0, 1.1)))
    c1 = max(2.0, min(94.0, 18.0 + _wave(t, 23.0, 11.0, 1.5) + _wave(t, 7.1, 5.0, 0.3)))
    c2 = max(4.0, min(92.0, 29.0 + _wave(t, 15.0, 16.0, 2.4) + _wave(t, 4.9, 7.0, 2.2)))
    c3 = max(2.0, min(90.0, 15.0 + _wave(t, 29.0, 9.0, 3.7) + _wave(t, 6.3, 4.5, 0.8)))
    cores_pct = [round(c0, 1), round(c1, 1), round(c2, 1), round(c3, 1)]
    cpu_pct = round(sum(cores_pct) / len(cores_pct), 1)

    temp_c = round(47.4 + (cpu_pct * 0.14) + _wave(t, 41.0, 1.8, 0.5), 1)
    freq_mhz = 2400 if cpu_pct > 30 else 1800 if cpu_pct > 18 else 1500

    mem_total = 8 * 1024**3
    mem_used = int(mem_total * (0.36 + _wave(t, 60.0, 0.03, 0.4)))
    mem_cached = int(mem_total * 0.24)
    swap_total = 2 * 1024**3
    swap_used = int(swap_total * 0.04)

    disk_total = 256 * 1024**3
    disk_used = int(disk_total * 0.428)
    nvme_total = 1000 * 1024**3
    nvme_used = int(nvme_total * 0.562)

    eth_rx = int(max(12_000, 1_450_000 + _wave(t, 11.0, 950_000, 0.2) + _wave(t, 3.7, 320_000, 1.4)))
    eth_tx = int(max(8_000, 520_000 + _wave(t, 13.0, 280_000, 1.8) + _wave(t, 4.3, 110_000, 0.7)))
    ts_rx = int(max(1_000, 84_000 + _wave(t, 17.0, 48_000, 2.0)))
    ts_tx = int(max(1_000, 62_000 + _wave(t, 19.0, 35_000, 0.5)))

    return {
        "hostname": "pi-station-01",
        "model": "Raspberry Pi 5 Model B Rev 1.0",
        "os": "Debian GNU/Linux 12 (bookworm)",
        "kernel": "6.6.74+rpt-rpi-2712 aarch64",
        "arch": "aarch64",
        "cores": 4,
        "uptime_s": int(_BOOT_OFFSET_S + t),
        "load": [
            round(0.45 + cpu_pct / 90.0, 2),
            round(0.52 + _wave(t, 50.0, 0.08, 0.2), 2),
            round(0.49, 2),
        ],
        "cpu_pct": cpu_pct,
        "cpu_mhz": freq_mhz,
        "cpu_min_mhz": 1500,
        "cpu_max_mhz": 2400,
        "cpu_governor": "schedutil",
        "cores_pct": cores_pct,
        "mem_total": mem_total,
        "mem_used": mem_used,
        "mem_cached": mem_cached,
        "mem_pct": round(100.0 * mem_used / mem_total, 1),
        "swap_total": swap_total,
        "swap_used": swap_used,
        "swap_pct": round(100.0 * swap_used / swap_total, 1),
        "disk_total": disk_total,
        "disk_used": disk_used,
        "disk_pct": round(100.0 * disk_used / disk_total, 1),
        "mounts": [
            {
                "mount": "/",
                "device": "/dev/mmcblk0p2",
                "fstype": "ext4",
                "total": disk_total,
                "used": disk_used,
                "free": disk_total - disk_used,
                "pct": round(100.0 * disk_used / disk_total, 1),
            },
            {
                "mount": "/mnt/nvme",
                "device": "/dev/nvme0n1p1",
                "fstype": "ext4",
                "total": nvme_total,
                "used": nvme_used,
                "free": nvme_total - nvme_used,
                "pct": round(100.0 * nvme_used / nvme_total, 1),
            },
            {
                "mount": "/boot/firmware",
                "device": "/dev/mmcblk0p1",
                "fstype": "vfat",
                "total": 512 * 1024**2,
                "used": 78 * 1024**2,
                "free": 434 * 1024**2,
                "pct": 15.2,
            },
        ],
        "disk_io": {
            "read_bps": int(max(4096, 420_000 + _wave(t, 9.0, 260_000, 0.9))),
            "write_bps": int(max(4096, 1_180_000 + _wave(t, 7.5, 420_000, 2.1))),
        },
        "temp_c": temp_c,
        "rpi": {
            "available": True,
            "core_volts": round(0.872 + _wave(t, 12.0, 0.008, 0.3), 4),
            "arm_clock_mhz": freq_mhz,
            "gpu_clock_mhz": 500,
            "arm_mem_mb": 7936,
            "gpu_mem_mb": 256,
            "throttled_hex": "0x0",
            "under_voltage_now": False,
            "freq_capped_now": False,
            "throttled_now": False,
            "soft_temp_limit_now": False,
            "under_voltage_occurred": False,
            "freq_capped_occurred": False,
            "throttled_occurred": False,
            "soft_temp_limit_occurred": False,
            "fan_rpm": int(2450 + _wave(t, 25.0, 180, 0.4)),
        },
        "net": {
            "eth0": {
                "rx_bps": eth_rx,
                "tx_bps": eth_tx,
                "rx_total": 48_920_114_200 + int(t * eth_rx),
                "tx_total": 19_412_880_512 + int(t * eth_tx),
                "ip": "192.168.1.42",
                "state": "up",
                "speed_mbps": 1000,
            },
            "tailscale0": {
                "rx_bps": ts_rx,
                "tx_bps": ts_tx,
                "rx_total": 3_120_445_900 + int(t * ts_rx),
                "tx_total": 2_418_220_100 + int(t * ts_tx),
                "ip": "100.84.22.17",
                "state": "up",
                "speed_mbps": None,
            },
        },
        "wifi": {
            "interface": "wlan0",
            "ssid": "HomeLab-5G",
            "signal_dbm": -54,
            "quality_pct": 82,
        },
        "demo": True,
        "time": now_dt.isoformat(),
    }


def demo_processes() -> list[dict[str, Any]]:
    t = time.monotonic() - _START_MONO
    return [
        {
            "pid": 842,
            "user": "root",
            "name": "mediamtx",
            "cpu_pct": round(11.4 + _wave(t, 9.0, 2.2, 0.3), 1),
            "mem_pct": 2.4,
            "rss_bytes": 198 * 1024**2,
            "command": "/usr/local/bin/mediamtx /etc/mediamtx.yml",
        },
        {
            "pid": 1204,
            "user": "pi",
            "name": "uvicorn",
            "cpu_pct": round(2.8 + _wave(t, 12.0, 0.8, 1.1), 1),
            "mem_pct": 1.1,
            "rss_bytes": 92 * 1024**2,
            "command": "venv/bin/python server.py",
        },
        {
            "pid": 1689,
            "user": "root",
            "name": "dockerd",
            "cpu_pct": round(3.6 + _wave(t, 15.0, 1.1, 2.0), 1),
            "mem_pct": 3.2,
            "rss_bytes": 265 * 1024**2,
            "command": "/usr/bin/dockerd -H fd://",
        },
        {
            "pid": 2031,
            "user": "999",
            "name": "pihole-FTL",
            "cpu_pct": round(1.9 + _wave(t, 7.0, 0.6, 0.7), 1),
            "mem_pct": 1.8,
            "rss_bytes": 148 * 1024**2,
            "command": "/usr/bin/pihole-FTL no-daemon",
        },
        {
            "pid": 2410,
            "user": "1000",
            "name": "jellyfin",
            "cpu_pct": round(4.2 + _wave(t, 14.0, 1.8, 1.9), 1),
            "mem_pct": 8.6,
            "rss_bytes": 712 * 1024**2,
            "command": "/jellyfin/jellyfin --datadir /config",
        },
        {
            "pid": 1492,
            "user": "root",
            "name": "tailscaled",
            "cpu_pct": 0.8,
            "mem_pct": 0.9,
            "rss_bytes": 74 * 1024**2,
            "command": "/usr/sbin/tailscaled --state=/var/lib/tailscale/tailscaled.state",
        },
        {
            "pid": 1219,
            "user": "pi",
            "name": "python3",
            "cpu_pct": 0.3,
            "mem_pct": 0.4,
            "rss_bytes": 31 * 1024**2,
            "command": "venv/bin/python logger.py",
        },
        {
            "pid": 2901,
            "user": "1000",
            "name": "syncthing",
            "cpu_pct": round(1.4 + _wave(t, 20.0, 0.7, 0.5), 1),
            "mem_pct": 2.1,
            "rss_bytes": 176 * 1024**2,
            "command": "/usr/bin/syncthing serve --no-browser",
        },
    ]


def demo_readings(start: datetime, end: datetime) -> list[dict[str, Any]]:
    span_s = max(60.0, (end - start).total_seconds())
    step_s = max(60.0, span_s / 360.0)
    rows: list[dict[str, Any]] = []
    cur = start
    while cur <= end:
        ts = cur.timestamp()
        hour = (ts % 86400) / 3600.0
        temp = 21.8 + 2.1 * math.sin((hour - 9.0) * math.pi / 12.0) + 0.35 * math.sin(ts / 1900.0)
        hum = 46.5 - 4.8 * math.sin((hour - 9.0) * math.pi / 12.0) + 1.1 * math.cos(ts / 2400.0)
        pres = 1014.2 + 2.4 * math.sin(ts / 43200.0) + 0.5 * math.cos(ts / 7200.0)
        gas = 148000 + 34000 * math.sin(ts / 14400.0) + 8500 * math.cos(ts / 3100.0)
        rows.append(
            {
                "t": cur.isoformat(),
                "temperature_c": round(temp, 2),
                "humidity_pct": round(max(20.0, min(85.0, hum)), 2),
                "pressure_hpa": round(pres, 2),
                "gas_ohms": round(max(12000.0, gas)),
            }
        )
        cur += timedelta(seconds=step_s)
    return rows


def demo_sensor_status(latest_t: str) -> dict[str, Any]:
    return {
        "model": "BME680",
        "state": "ok",
        "detected": True,
        "i2c_bus": 1,
        "i2c_bus_present": True,
        "i2c_addr": "0x76",
        "chip_id": "0x61",
        "heat_stable": True,
        "consecutive_errors": 0,
        "error": None,
        "interval_s": 60,
        "last_sample_at": latest_t,
        "sample_age_s": 14,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "summary": "BME680 @ 0x76 · Heater stable",
        "service": {
            "unit": "bme680-logger.service",
            "active": "active",
            "sub": "running",
            "pid": 1219,
            "restarts": 0,
            "since": "Mon 2026-12-14 06:41:09 UTC",
        },
    }


def demo_services() -> list[dict[str, Any]]:
    return [
        {
            "unit": "pi-station.service",
            "description": "Pi Station Telemetry & Home Server Hub",
            "active": "active",
            "sub": "running",
            "pid": 1204,
            "memory_bytes": 92 * 1024**2,
            "restarts": 0,
            "since": "14d 7h ago",
            "available": True,
        },
        {
            "unit": "bme680-logger.service",
            "description": "BME680 I2C Environmental Sensor Logger",
            "active": "active",
            "sub": "running",
            "pid": 1219,
            "memory_bytes": 31 * 1024**2,
            "restarts": 0,
            "since": "14d 7h ago",
            "available": True,
        },
        {
            "unit": "mediamtx.service",
            "description": "MediaMTX Camera & NVR Streamer",
            "active": "active",
            "sub": "running",
            "pid": 842,
            "memory_bytes": 198 * 1024**2,
            "restarts": 1,
            "since": "9d 12h ago",
            "available": True,
        },
        {
            "unit": "docker.service",
            "description": "Docker Application Container Engine",
            "active": "active",
            "sub": "running",
            "pid": 1689,
            "memory_bytes": 265 * 1024**2,
            "restarts": 0,
            "since": "14d 7h ago",
            "available": True,
        },
        {
            "unit": "tailscaled.service",
            "description": "Tailscale Mesh VPN Daemon",
            "active": "active",
            "sub": "running",
            "pid": 1492,
            "memory_bytes": 74 * 1024**2,
            "restarts": 0,
            "since": "14d 7h ago",
            "available": True,
        },
        {
            "unit": "ssh.service",
            "description": "OpenBSD Secure Shell Server",
            "active": "active",
            "sub": "running",
            "pid": 612,
            "memory_bytes": 14 * 1024**2,
            "restarts": 0,
            "since": "14d 7h ago",
            "available": True,
        },
        {
            "unit": "pihole-FTL.service",
            "description": "Pi-hole FTL DNS Engine",
            "active": "active",
            "sub": "running",
            "pid": 2031,
            "memory_bytes": 148 * 1024**2,
            "restarts": 0,
            "since": "6d 3h ago",
            "available": True,
        },
        {
            "unit": "caddy.service",
            "description": "Caddy Reverse Proxy & Auto-TLS",
            "active": "inactive",
            "sub": "dead",
            "pid": None,
            "memory_bytes": 0,
            "restarts": 0,
            "since": None,
            "available": True,
        },
    ]


def demo_service_logs(unit: str) -> list[str]:
    now = datetime.now(timezone.utc)
    lines = []
    messages = [
        f"Started {unit} — Precision Telemetry daemon ready.",
        "Loaded runtime configuration from /opt/pi-station/data/config.json",
        "Health probe passed (latency=1.4ms, status=OK)",
        "Published telemetry batch to local ring buffer (60 samples)",
        "Background watchdog cycle complete; zero errors detected",
        "Connected upstream listener on 127.0.0.1",
        "Heartbeat OK — memory footprint nominal",
    ]
    for idx, msg in enumerate(messages):
        ts = (now - timedelta(minutes=(len(messages) - idx) * 3)).strftime("%b %d %H:%M:%S")
        lines.append(f"{ts} pi-station-01 {unit.replace('.service', '')}[1204]: {msg}")
    return lines


def demo_docker_containers() -> list[dict[str, Any]]:
    t = time.monotonic() - _START_MONO
    return [
        {
            "id": "a91f4c82d10b",
            "name": "pihole",
            "image": "pihole/pihole:2025.04",
            "state": "running",
            "status": "Up 14 days (healthy)",
            "ports": "53/udp, 80->80/tcp",
            "cpu_pct": round(1.8 + _wave(t, 8.0, 0.5, 0.2), 1),
            "mem_usage": "148 MiB / 8 GiB",
            "mem_pct": 1.8,
        },
        {
            "id": "e44c7a12f09e",
            "name": "homeassistant",
            "image": "ghcr.io/home-assistant/home-assistant:stable",
            "state": "running",
            "status": "Up 11 days",
            "ports": "8123->8123/tcp",
            "cpu_pct": round(3.9 + _wave(t, 13.0, 1.4, 1.1), 1),
            "mem_usage": "642 MiB / 8 GiB",
            "mem_pct": 7.8,
        },
        {
            "id": "7b210e58c3aa",
            "name": "jellyfin",
            "image": "lscr.io/linuxserver/jellyfin:latest",
            "state": "running",
            "status": "Up 9 days (healthy)",
            "ports": "8096->8096/tcp",
            "cpu_pct": round(4.4 + _wave(t, 11.0, 1.9, 2.3), 1),
            "mem_usage": "712 MiB / 8 GiB",
            "mem_pct": 8.6,
        },
        {
            "id": "3d881fa02c11",
            "name": "portainer",
            "image": "portainer/portainer-ce:lts",
            "state": "running",
            "status": "Up 14 days",
            "ports": "9000->9000/tcp, 9443->9443/tcp",
            "cpu_pct": 0.4,
            "mem_usage": "46 MiB / 8 GiB",
            "mem_pct": 0.6,
        },
        {
            "id": "c19b65e401d7",
            "name": "uptime-kuma",
            "image": "louislam/uptime-kuma:1",
            "state": "running",
            "status": "Up 6 days (healthy)",
            "ports": "3001->3001/tcp",
            "cpu_pct": 0.9,
            "mem_usage": "118 MiB / 8 GiB",
            "mem_pct": 1.4,
        },
        {
            "id": "5f02a9b778e2",
            "name": "wireguard-backup",
            "image": "lscr.io/linuxserver/wireguard:latest",
            "state": "exited",
            "status": "Exited (0) 3 days ago",
            "ports": "",
            "cpu_pct": 0.0,
            "mem_usage": "0 B / 0 B",
            "mem_pct": 0.0,
        },
    ]


def demo_recordings_payload() -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    spans = []
    segments = []
    for offset_h in (18, 12, 6, 2):
        start_dt = now - timedelta(hours=offset_h)
        dur = 3600.0 if offset_h > 2 else 7120.0
        end_dt = min(now, start_dt + timedelta(seconds=dur))
        actual_dur = max(60.0, (end_dt - start_dt).total_seconds())
        spans.append(
            {
                "start": start_dt.isoformat(),
                "end": end_dt.isoformat(),
                "duration_s": round(actual_dur, 1),
            }
        )
        seg_name = start_dt.strftime("%Y-%m-%d_%H-%M-%S-000000.mp4")
        segments.append(
            {
                "name": seg_name,
                "start": start_dt.isoformat(),
                "end": end_dt.isoformat(),
                "mtime": end_dt.isoformat(),
                "size_bytes": int(actual_dur * 245_000),
                "duration_s": round(actual_dur, 1),
                "is_active": offset_h == 2,
            }
        )
    segments.reverse()
    return {
        "now": now.isoformat(),
        "playback_available": False,
        "playback_error": "Demo mode — connect MediaMTX on Raspberry Pi for live MP4 playback",
        "config": {
            "retention": "7d",
            "segment_duration": "1h",
            "path": "cam",
        },
        "storage": {
            "recordings_bytes": sum(s["size_bytes"] for s in segments),
            "segment_count": len(segments),
            "total_duration_s": round(sum(s["duration_s"] for s in spans), 1),
            "oldest": spans[0]["start"],
            "newest": spans[-1]["end"],
            "disk": {
                "total_bytes": 256 * 1024**3,
                "used_bytes": int(256 * 1024**3 * 0.428),
                "free_bytes": int(256 * 1024**3 * 0.572),
                "used_pct": 42.8,
            },
        },
        "spans": spans,
        "segments": segments,
        "demo": True,
    }
