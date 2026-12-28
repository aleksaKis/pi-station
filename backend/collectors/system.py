"""Deep Raspberry Pi & Linux host telemetry collector with rolling history & alerts."""

from __future__ import annotations

import os
import platform
import re
import shutil
import socket
import subprocess
import threading
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any

from backend.config import DEMO_MODE, HISTORY_SIZE, HOST_SAMPLE_INTERVAL, config_store
from backend.demo import demo_host_snapshot, demo_processes

KEEP_IFACES_PREFIXES = ("eth", "en", "wlan", "wl", "tailscale", "wg", "usb")
IGNORE_FSTYPES = {
    "tmpfs",
    "devtmpfs",
    "squashfs",
    "overlay",
    "proc",
    "sysfs",
    "cgroup",
    "cgroup2",
    "mqueue",
    "debugfs",
    "tracefs",
    "securityfs",
    "pstore",
    "autofs",
    "fusectl",
    "configfs",
    "devpts",
    "hugetlbfs",
    "rpc_pipefs",
    "nsfs",
    "ramfs",
}
_VCGENCMD = shutil.which("vcgencmd")


def _read_text(path: str) -> str | None:
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            return handle.read().strip()
    except OSError:
        return None


def _run_vcgencmd(*args: str) -> str | None:
    if not _VCGENCMD:
        return None
    try:
        proc = subprocess.run(
            [_VCGENCMD, *args],
            capture_output=True,
            text=True,
            timeout=1.5,
            check=False,
        )
        if proc.returncode == 0:
            return proc.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return None


def _read_proc_cpus():
    agg = None
    cores = []
    with open("/proc/stat", "r", encoding="utf-8") as handle:
        for line in handle:
            if not line.startswith("cpu"):
                break
            parts = [int(part) for part in line.split()[1:]]
            idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
            total = sum(parts)
            if line.startswith("cpu "):
                agg = (idle, total)
            else:
                cores.append((idle, total))
    return agg, cores


def _read_net_counters() -> dict[str, tuple[int, int]]:
    totals: dict[str, tuple[int, int]] = {}
    with open("/proc/net/dev", "r", encoding="utf-8") as handle:
        lines = handle.readlines()[2:]
    for line in lines:
        if ":" not in line:
            continue
        name, data = line.split(":", 1)
        cols = data.split()
        if len(cols) < 9:
            continue
        totals[name.strip()] = (int(cols[0]), int(cols[8]))
    return totals


def _read_disk_io_sectors() -> tuple[int, int]:
    read_sectors = 0
    write_sectors = 0
    try:
        with open("/proc/diskstats", "r", encoding="utf-8") as handle:
            for line in handle:
                cols = line.split()
                if len(cols) < 10:
                    continue
                name = cols[2]
                if re.match(r"^(mmcblk\d+|nvme\d+n\d+|sd[a-z]+|vd[a-z]+)$", name):
                    read_sectors += int(cols[5])
                    write_sectors += int(cols[9])
    except OSError:
        pass
    return read_sectors, write_sectors


def _delta_pct(prev, cur) -> float | None:
    if not prev or not cur:
        return None
    delta_total = cur[1] - prev[1]
    if delta_total <= 0:
        return None
    delta_idle = cur[0] - prev[0]
    value = 100.0 * (delta_total - delta_idle) / delta_total
    return round(max(0.0, min(100.0, value)), 1)


def _read_mem() -> dict[str, Any]:
    info: dict[str, int] = {}
    with open("/proc/meminfo", "r", encoding="utf-8") as handle:
        for line in handle:
            key, _, rest = line.partition(":")
            parts = rest.split()
            if parts:
                info[key] = int(parts[0]) * 1024
    total = info.get("MemTotal", 0)
    avail = info.get("MemAvailable", info.get("MemFree", 0))
    used = max(0, total - avail)
    cached = info.get("Cached", 0) + info.get("Buffers", 0)
    swap_total = info.get("SwapTotal", 0)
    swap_free = info.get("SwapFree", 0)
    swap_used = max(0, swap_total - swap_free)
    return {
        "mem_total": total,
        "mem_used": used,
        "mem_cached": cached,
        "mem_pct": round(100.0 * used / total, 1) if total else 0.0,
        "swap_total": swap_total,
        "swap_used": swap_used,
        "swap_pct": round(100.0 * swap_used / swap_total, 1) if swap_total else 0.0,
    }


def _read_mounts() -> list[dict[str, Any]]:
    mounts: list[dict[str, Any]] = []
    seen_devs: set[str] = set()
    try:
        with open("/proc/mounts", "r", encoding="utf-8") as handle:
            for line in handle:
                parts = line.split()
                if len(parts) < 3:
                    continue
                device, mount, fstype = parts[0], parts[1], parts[2]
                if fstype in IGNORE_FSTYPES or not device.startswith("/dev/"):
                    continue
                if device in seen_devs and mount != "/":
                    continue
                seen_devs.add(device)
                try:
                    vfs = os.statvfs(mount)
                except OSError:
                    continue
                total = vfs.f_frsize * vfs.f_blocks
                if total <= 0:
                    continue
                free = vfs.f_frsize * vfs.f_bavail
                used = max(0, total - (vfs.f_frsize * vfs.f_bfree))
                denom = used + free
                pct = round(100.0 * used / denom, 1) if denom else 0.0
                mounts.append(
                    {
                        "mount": mount,
                        "device": device,
                        "fstype": fstype,
                        "total": total,
                        "used": used,
                        "free": free,
                        "pct": pct,
                    }
                )
    except OSError:
        pass
    if not mounts:
        vfs = os.statvfs("/")
        total = vfs.f_frsize * vfs.f_blocks
        free = vfs.f_frsize * vfs.f_bavail
        used = max(0, total - (vfs.f_frsize * vfs.f_bfree))
        denom = used + free
        mounts.append(
            {
                "mount": "/",
                "device": "/dev/root",
                "fstype": "ext4",
                "total": total,
                "used": used,
                "free": free,
                "pct": round(100.0 * used / denom, 1) if denom else 0.0,
            }
        )
    mounts.sort(key=lambda m: (0 if m["mount"] == "/" else 1, m["mount"]))
    return mounts


def _read_os_pretty() -> str:
    raw = _read_text("/etc/os-release")
    if raw:
        for line in raw.splitlines():
            if line.startswith("PRETTY_NAME="):
                return line.split("=", 1)[1].strip().strip('"')
    return f"{platform.system()} {platform.release()}"


def _read_model() -> str:
    try:
        with open("/proc/device-tree/model", "rb") as handle:
            return handle.read().decode(errors="replace").strip("\x00").strip()
    except OSError:
        return platform.machine()


def _read_temp() -> float | None:
    raw = _read_text("/sys/class/thermal/thermal_zone0/temp")
    if raw:
        try:
            return round(int(raw) / 1000.0, 1)
        except ValueError:
            pass
    vc = _run_vcgencmd("measure_temp")
    if vc:
        match = re.search(r"([0-9.]+)", vc)
        if match:
            return round(float(match.group(1)), 1)
    return None


def _read_cpu_freq_info() -> tuple[int | None, int | None, int | None, str | None]:
    def _khz_to_mhz(path: str) -> int | None:
        raw = _read_text(path)
        if not raw:
            return None
        try:
            return int(int(raw) / 1000)
        except ValueError:
            return None

    base = "/sys/devices/system/cpu/cpu0/cpufreq"
    cur = _khz_to_mhz(f"{base}/scaling_cur_freq")
    lo = _khz_to_mhz(f"{base}/scaling_min_freq")
    hi = _khz_to_mhz(f"{base}/scaling_max_freq")
    gov = _read_text(f"{base}/scaling_governor")
    return cur, lo, hi, gov


def _read_fan_rpm() -> int | None:
    hwmon_root = "/sys/class/hwmon"
    try:
        for entry in os.scandir(hwmon_root):
            fan_path = os.path.join(entry.path, "fan1_input")
            raw = _read_text(fan_path)
            if raw and raw.isdigit():
                return int(raw)
    except OSError:
        pass
    return None


def _read_rpi_vcgencmd() -> dict[str, Any]:
    info: dict[str, Any] = {
        "available": False,
        "core_volts": None,
        "arm_clock_mhz": None,
        "gpu_clock_mhz": None,
        "arm_mem_mb": None,
        "gpu_mem_mb": None,
        "throttled_hex": None,
        "under_voltage_now": False,
        "freq_capped_now": False,
        "throttled_now": False,
        "soft_temp_limit_now": False,
        "under_voltage_occurred": False,
        "freq_capped_occurred": False,
        "throttled_occurred": False,
        "soft_temp_limit_occurred": False,
        "fan_rpm": _read_fan_rpm(),
    }
    if not _VCGENCMD:
        return info

    throttled = _run_vcgencmd("get_throttled")
    volts = _run_vcgencmd("measure_volts", "core")
    arm_clk = _run_vcgencmd("measure_clock", "arm")
    gpu_clk = _run_vcgencmd("measure_clock", "core")
    arm_mem = _run_vcgencmd("get_mem", "arm")
    gpu_mem = _run_vcgencmd("get_mem", "gpu")

    if any((throttled, volts, arm_clk, gpu_clk, arm_mem, gpu_mem)):
        info["available"] = True

    if throttled and "=" in throttled:
        hex_str = throttled.split("=", 1)[1].strip()
        info["throttled_hex"] = hex_str
        try:
            flags = int(hex_str, 16)
            info["under_voltage_now"] = bool(flags & (1 << 0))
            info["freq_capped_now"] = bool(flags & (1 << 1))
            info["throttled_now"] = bool(flags & (1 << 2))
            info["soft_temp_limit_now"] = bool(flags & (1 << 3))
            info["under_voltage_occurred"] = bool(flags & (1 << 16))
            info["freq_capped_occurred"] = bool(flags & (1 << 17))
            info["throttled_occurred"] = bool(flags & (1 << 18))
            info["soft_temp_limit_occurred"] = bool(flags & (1 << 19))
        except ValueError:
            pass

    if volts:
        m = re.search(r"([0-9.]+)V", volts)
        if m:
            info["core_volts"] = round(float(m.group(1)), 4)

    for raw_clk, key in ((arm_clk, "arm_clock_mhz"), (gpu_clk, "gpu_clock_mhz")):
        if raw_clk and "=" in raw_clk:
            try:
                info[key] = int(round(int(raw_clk.split("=", 1)[1].strip()) / 1_000_000))
            except ValueError:
                pass

    for raw_mem, key in ((arm_mem, "arm_mem_mb"), (gpu_mem, "gpu_mem_mb")):
        if raw_mem and "=" in raw_mem:
            m = re.search(r"(\d+)", raw_mem.split("=", 1)[1])
            if m:
                info[key] = int(m.group(1))

    return info


def _iface_ips() -> dict[str, str]:
    ips: dict[str, str] = {}
    try:
        proc = subprocess.run(
            ["ip", "-4", "-o", "addr", "show"],
            capture_output=True,
            text=True,
            timeout=2,
            check=False,
        )
        if proc.returncode == 0:
            for line in proc.stdout.splitlines():
                parts = line.split()
                if len(parts) >= 4:
                    iface = parts[1]
                    addr = parts[3].split("/")[0]
                    if iface not in ips:
                        ips[iface] = addr
    except (OSError, subprocess.SubprocessError):
        pass
    return ips


def _read_wifi() -> dict[str, Any] | None:
    try:
        with open("/proc/net/wireless", "r", encoding="utf-8") as handle:
            lines = handle.readlines()[2:]
    except OSError:
        return None
    for line in lines:
        if ":" not in line:
            continue
        iface, rest = line.split(":", 1)
        iface = iface.strip()
        cols = rest.split()
        if len(cols) < 3:
            continue
        try:
            link_q = float(cols[1].rstrip("."))
            signal_dbm = int(float(cols[2].rstrip(".")))
        except ValueError:
            continue
        ssid = None
        if shutil.which("iwgetid"):
            try:
                p = subprocess.run(
                    ["iwgetid", iface, "-r"],
                    capture_output=True,
                    text=True,
                    timeout=1.5,
                    check=False,
                )
                if p.returncode == 0 and p.stdout.strip():
                    ssid = p.stdout.strip()
            except (OSError, subprocess.SubprocessError):
                pass
        quality_pct = int(max(0, min(100, round((link_q / 70.0) * 100.0))))
        return {
            "interface": iface,
            "ssid": ssid,
            "signal_dbm": signal_dbm,
            "quality_pct": quality_pct,
        }
    return None


def _take_sample():
    return time.monotonic(), _read_proc_cpus(), _read_net_counters(), _read_disk_io_sectors()


def _build_linux_snapshot(prev_sample, cur_sample, rpi_cache: dict[str, Any]) -> dict[str, Any]:
    now, cpu, nets, disk_io = cur_sample
    prev_now, prev_cpu, prev_nets, prev_disk_io = prev_sample
    dt = now - prev_now
    cpu_pct = None
    core_pcts = []
    rates: dict[str, Any] = {}
    ips = _iface_ips()

    if dt >= 0.05:
        cpu_pct = _delta_pct(prev_cpu[0], cpu[0])
        core_pcts = [_delta_pct(p, c) for p, c in zip(prev_cpu[1], cpu[1])]
        for name, (rx, tx) in nets.items():
            if name == "lo":
                continue
            if not name.startswith(KEEP_IFACES_PREFIXES):
                continue
            state = _read_text(f"/sys/class/net/{name}/operstate") or "unknown"
            if state == "down" and name not in ips:
                continue
            prev_rx, prev_tx = prev_nets.get(name, (rx, tx))
            speed_raw = _read_text(f"/sys/class/net/{name}/speed")
            speed_mbps = int(speed_raw) if speed_raw and speed_raw.isdigit() and int(speed_raw) > 0 else None
            rates[name] = {
                "rx_bps": int(round(max(0.0, (rx - prev_rx) / dt))),
                "tx_bps": int(round(max(0.0, (tx - prev_tx) / dt))),
                "rx_total": rx,
                "tx_total": tx,
                "ip": ips.get(name),
                "state": state,
                "speed_mbps": speed_mbps,
            }
        read_bps = int(round(max(0.0, (disk_io[0] - prev_disk_io[0]) * 512.0 / dt)))
        write_bps = int(round(max(0.0, (disk_io[1] - prev_disk_io[1]) * 512.0 / dt)))
    else:
        read_bps = 0
        write_bps = 0

    mem = _read_mem()
    mounts = _read_mounts()
    root_mount = next((m for m in mounts if m["mount"] == "/"), mounts[0])
    load_parts = (_read_text("/proc/loadavg") or "0 0 0").split()
    uptime_s = int(float((_read_text("/proc/uptime") or "0").split()[0]))
    cur_mhz, min_mhz, max_mhz, governor = _read_cpu_freq_info()
    uname = os.uname()

    return {
        "hostname": uname.nodename,
        "model": _read_model(),
        "os": _read_os_pretty(),
        "kernel": f"{uname.release} {uname.machine}",
        "arch": uname.machine,
        "cores": os.cpu_count() or len(core_pcts),
        "uptime_s": uptime_s,
        "load": [round(float(part), 2) for part in load_parts[:3]],
        "cpu_pct": cpu_pct,
        "cpu_mhz": cur_mhz,
        "cpu_min_mhz": min_mhz,
        "cpu_max_mhz": max_mhz,
        "cpu_governor": governor,
        "cores_pct": core_pcts,
        **mem,
        "disk_total": root_mount["total"],
        "disk_used": root_mount["used"],
        "disk_pct": root_mount["pct"],
        "mounts": mounts,
        "disk_io": {"read_bps": read_bps, "write_bps": write_bps},
        "temp_c": _read_temp(),
        "rpi": rpi_cache,
        "net": rates,
        "wifi": _read_wifi(),
        "demo": False,
        "time": datetime.now(timezone.utc).isoformat(),
    }


def list_top_processes(limit: int = 25) -> list[dict[str, Any]]:
    if DEMO_MODE:
        return demo_processes()[:limit]
    try:
        proc = subprocess.run(
            ["ps", "-eo", "pid,user,comm,%cpu,%mem,rss,args", "--sort=-%cpu"],
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        if proc.returncode != 0:
            return []
    except (OSError, subprocess.SubprocessError):
        return []

    rows: list[dict[str, Any]] = []
    for line in proc.stdout.splitlines()[1 : limit + 1]:
        parts = line.strip().split(None, 6)
        if len(parts) < 6:
            continue
        try:
            pid = int(parts[0])
            cpu_pct = float(parts[3])
            mem_pct = float(parts[4])
            rss_kb = int(parts[5])
        except ValueError:
            continue
        rows.append(
            {
                "pid": pid,
                "user": parts[1],
                "name": parts[2],
                "cpu_pct": round(cpu_pct, 1),
                "mem_pct": round(mem_pct, 1),
                "rss_bytes": rss_kb * 1024,
                "command": parts[6] if len(parts) > 6 else parts[2],
            }
        )
    return rows


def compute_alerts(
    host: dict[str, Any],
    sensor: dict[str, Any] | None = None,
    latest_reading: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    cfg = config_store.get()
    th = cfg.get("thresholds", {})
    alerts: list[dict[str, Any]] = []

    temp_c = host.get("temp_c")
    if isinstance(temp_c, (int, float)):
        if temp_c >= th.get("cpu_temp_crit_c", 80.0):
            alerts.append(
                {
                    "id": "cpu-temp-crit",
                    "severity": "critical",
                    "category": "thermal",
                    "title": "Critical SoC Temperature",
                    "message": f"Raspberry Pi SoC at {temp_c:.1f}°C (threshold {th.get('cpu_temp_crit_c', 80)}°C)",
                }
            )
        elif temp_c >= th.get("cpu_temp_warn_c", 70.0):
            alerts.append(
                {
                    "id": "cpu-temp-warn",
                    "severity": "warning",
                    "category": "thermal",
                    "title": "Elevated SoC Temperature",
                    "message": f"Raspberry Pi SoC at {temp_c:.1f}°C (threshold {th.get('cpu_temp_warn_c', 70)}°C)",
                }
            )

    rpi = host.get("rpi") or {}
    if rpi.get("under_voltage_now"):
        alerts.append(
            {
                "id": "rpi-undervolt-now",
                "severity": "critical",
                "category": "power",
                "title": "Under-Voltage Detected",
                "message": "Power supply voltage dropped below 4.63V — check USB-C PSU & cable.",
            }
        )
    elif rpi.get("under_voltage_occurred"):
        alerts.append(
            {
                "id": "rpi-undervolt-past",
                "severity": "warning",
                "category": "power",
                "title": "Under-Voltage Occurred Since Boot",
                "message": "Power dip logged by firmware since last reboot.",
            }
        )
    if rpi.get("throttled_now"):
        alerts.append(
            {
                "id": "rpi-throttled-now",
                "severity": "critical",
                "category": "thermal",
                "title": "CPU Actively Throttled",
                "message": "ARM clock is currently throttled due to thermal or power limits.",
            }
        )

    cpu_pct = host.get("cpu_pct")
    if isinstance(cpu_pct, (int, float)) and cpu_pct >= th.get("cpu_pct_warn", 85.0):
        alerts.append(
            {
                "id": "cpu-high",
                "severity": "warning",
                "category": "compute",
                "title": "High CPU Utilization",
                "message": f"CPU load at {cpu_pct:.1f}% (threshold {th.get('cpu_pct_warn', 85)}%)",
            }
        )

    mem_pct = host.get("mem_pct")
    if isinstance(mem_pct, (int, float)) and mem_pct >= th.get("mem_pct_warn", 85.0):
        alerts.append(
            {
                "id": "mem-high",
                "severity": "warning",
                "category": "memory",
                "title": "High Memory Usage",
                "message": f"RAM usage at {mem_pct:.1f}% (threshold {th.get('mem_pct_warn', 85)}%)",
            }
        )

    for mount in host.get("mounts") or []:
        if mount.get("pct", 0) >= th.get("disk_pct_warn", 85.0):
            alerts.append(
                {
                    "id": f"disk-{mount['mount']}",
                    "severity": "warning" if mount["pct"] < 95 else "critical",
                    "category": "storage",
                    "title": f"Low Disk Space on {mount['mount']}",
                    "message": f"{mount['mount']} is {mount['pct']:.1f}% full ({mount['device']})",
                }
            )

    if sensor and sensor.get("state") in ("not_detected", "service_down", "error"):
        alerts.append(
            {
                "id": "sensor-fault",
                "severity": "warning",
                "category": "environment",
                "title": "BME680 Sensor Attention",
                "message": sensor.get("summary") or "Environmental sensor requires attention.",
            }
        )

    if latest_reading:
        gas = latest_reading.get("gas_ohms")
        if isinstance(gas, (int, float)) and gas < th.get("gas_ohms_warn", 50000.0):
            alerts.append(
                {
                    "id": "air-quality-low",
                    "severity": "warning",
                    "category": "environment",
                    "title": "Elevated VOC / Lower Air Quality",
                    "message": f"Gas resistance dropped to {int(gas):,} Ω (threshold {int(th.get('gas_ohms_warn', 50000)):,} Ω)",
                }
            )

    return alerts


class HostTelemetrySampler:
    """Background telemetry sampler with rolling history ring buffer."""

    def __init__(self, interval: float = HOST_SAMPLE_INTERVAL, history_size: int = HISTORY_SIZE) -> None:
        self.interval = max(0.5, interval)
        self.lock = threading.Lock()
        self.snapshot: dict[str, Any] | None = None
        self.history: deque[dict[str, Any]] = deque(maxlen=history_size)
        self.error: str | None = None
        self._started = False
        self._ready = threading.Event()

    def start(self) -> None:
        with self.lock:
            if self._started:
                return
            self._started = True
        thread = threading.Thread(target=self._run, name="pi-station-telemetry", daemon=True)
        thread.start()

    def _record_history_point(self, snap: dict[str, Any]) -> None:
        rx_total = sum(v.get("rx_bps", 0) for v in (snap.get("net") or {}).values())
        tx_total = sum(v.get("tx_bps", 0) for v in (snap.get("net") or {}).values())
        self.history.append(
            {
                "t": snap["time"],
                "cpu_pct": snap.get("cpu_pct") or 0.0,
                "temp_c": snap.get("temp_c"),
                "mem_pct": snap.get("mem_pct") or 0.0,
                "rx_bps": rx_total,
                "tx_bps": tx_total,
                "disk_read_bps": (snap.get("disk_io") or {}).get("read_bps", 0),
                "disk_write_bps": (snap.get("disk_io") or {}).get("write_bps", 0),
            }
        )

    def _run(self) -> None:
        prev = None
        last_vc = 0.0
        rpi_cache = _read_rpi_vcgencmd() if not DEMO_MODE else {}
        while True:
            try:
                if DEMO_MODE:
                    snap = demo_host_snapshot()
                else:
                    if prev is None:
                        prev = _take_sample()
                        time.sleep(0.2)
                    cur = _take_sample()
                    now_m = time.monotonic()
                    if now_m - last_vc >= 3.0:
                        rpi_cache = _read_rpi_vcgencmd()
                        last_vc = now_m
                    snap = _build_linux_snapshot(prev, cur, rpi_cache)
                    prev = cur
                with self.lock:
                    self.snapshot = snap
                    self._record_history_point(snap)
                    self.error = None
                self._ready.set()
            except (OSError, ValueError) as exc:
                with self.lock:
                    self.error = str(exc)
                self._ready.set()
            time.sleep(self.interval)

    def get_snapshot(self) -> dict[str, Any]:
        self.start()
        self._ready.wait(timeout=2.5)
        with self.lock:
            if self.snapshot is not None:
                return dict(self.snapshot)
            if self.error is not None:
                raise OSError(self.error)
        return demo_host_snapshot()

    def get_history(self) -> list[dict[str, Any]]:
        self.start()
        with self.lock:
            return list(self.history)


host_sampler = HostTelemetrySampler()
