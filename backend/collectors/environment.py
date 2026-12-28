"""BME680 environmental data cache, derived atmospheric metrics, and sensor health."""

from __future__ import annotations

import csv
import io
import json
import math
import os
import subprocess
import threading
import time
from bisect import bisect_left, bisect_right
from datetime import datetime, timedelta, timezone
from typing import Any

from backend.config import CSV_PATH, DEMO_MODE, I2C_BUS, LOGGER_SERVICE, STATUS_PATH
from backend.demo import demo_readings, demo_sensor_status

HEADER = ["timestamp", "temperature_c", "humidity_pct", "pressure_hpa", "gas_ohms"]
MAX_POINTS = 800
LARGE_ROWS = 1500
DEFAULT_HOURS = 24


def parse_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        stamp = datetime.fromisoformat(text)
    except ValueError:
        return None
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return stamp.astimezone(timezone.utc)


def num(value: Any) -> float | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def compute_derived_metrics(
    latest: dict[str, Any] | None,
    previous: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute Dew Point (°C), Heat Index / Feels Like (°C), IAQ score (0-100), and Pressure trend."""
    if not latest:
        return {
            "dew_point_c": None,
            "feels_like_c": None,
            "iaq_score": None,
            "iaq_label": None,
            "pressure_trend": None,
        }

    t = latest.get("temperature_c")
    rh = latest.get("humidity_pct")
    gas = latest.get("gas_ohms")
    pres = latest.get("pressure_hpa")

    dew_point = None
    feels_like = None
    if isinstance(t, (int, float)) and isinstance(rh, (int, float)) and rh > 0:
        # Magnus-Tetens dew point approximation
        a, b = 17.625, 243.04
        gamma = math.log(rh / 100.0) + (a * t) / (b + t)
        dew_point = round((b * gamma) / (a - gamma), 1)
        # Steadman apparent temperature / simple indoor heat index
        e = (rh / 100.0) * 6.105 * math.exp((17.27 * t) / (237.7 + t))
        feels_like = round(t + 0.33 * e - 4.0, 1)

    iaq_score = None
    iaq_label = None
    if isinstance(gas, (int, float)) and gas > 0:
        # Composite IAQ estimate (0-100, higher is cleaner) using BME680 gas + humidity comfort band
        gas_norm = max(0.0, min(1.0, (math.log10(max(1000.0, gas)) - 3.7) / (5.4 - 3.7)))
        hum_score = 1.0
        if isinstance(rh, (int, float)):
            hum_offset = abs(rh - 45.0)
            hum_score = max(0.0, 1.0 - (hum_offset / 55.0))
        iaq_score = int(round((gas_norm * 0.78 + hum_score * 0.22) * 100.0))
        if iaq_score >= 80:
            iaq_label = "Excellent"
        elif iaq_score >= 60:
            iaq_label = "Good"
        elif iaq_score >= 40:
            iaq_label = "Moderate"
        else:
            iaq_label = "Poor"

    pressure_trend = None
    if isinstance(pres, (int, float)) and previous and isinstance(previous.get("pressure_hpa"), (int, float)):
        diff = pres - previous["pressure_hpa"]
        if diff > 0.15:
            pressure_trend = "rising"
        elif diff < -0.15:
            pressure_trend = "falling"
        else:
            pressure_trend = "steady"

    return {
        "dew_point_c": dew_point,
        "feels_like_c": feels_like,
        "iaq_score": iaq_score,
        "iaq_label": iaq_label,
        "pressure_trend": pressure_trend,
    }


def pack_with_ts(row: dict[str, str]):
    stamp = parse_ts(row.get("timestamp", ""))
    if stamp is None:
        return None
    return (
        stamp.timestamp(),
        {
            "t": stamp.isoformat(),
            "temperature_c": num(row.get("temperature_c")),
            "humidity_pct": num(row.get("humidity_pct")),
            "pressure_hpa": num(row.get("pressure_hpa")),
            "gas_ohms": num(row.get("gas_ohms")),
        },
    )


class CsvCache:
    """Thread-safe incremental cache for readings.csv."""

    def __init__(self, path: str) -> None:
        self.path = path
        self.lock = threading.Lock()
        self.ino: int | None = None
        self.mtime_ns: int | None = None
        self.size = 0
        self.offset = 0
        self.header = list(HEADER)
        self.timestamps: list[float] = []
        self.rows: list[dict[str, Any]] = []
        self.is_sorted = True

    def _reset(self) -> None:
        self.ino = None
        self.mtime_ns = None
        self.size = 0
        self.offset = 0
        self.header = list(HEADER)
        self.timestamps = []
        self.rows = []
        self.is_sorted = True

    def _ingest_text(self, text: str, from_start: bool) -> None:
        reader = csv.reader(io.StringIO(text))
        first_row = from_start
        for cols in reader:
            if not cols:
                continue
            if first_row:
                first_row = False
                if cols[0].strip() == "timestamp":
                    self.header = [c.strip() for c in cols]
                    continue
            if cols[0].strip() == "timestamp":
                continue
            row_dict = {
                key: cols[idx] if idx < len(cols) else ""
                for idx, key in enumerate(self.header)
            }
            packed = pack_with_ts(row_dict)
            if packed is None:
                continue
            ts, item = packed
            if self.timestamps and ts < self.timestamps[-1]:
                self.is_sorted = False
            self.timestamps.append(ts)
            self.rows.append(item)

    def _sync_locked(self) -> None:
        try:
            st = os.stat(self.path)
        except OSError:
            self._reset()
            return

        if self.ino == st.st_ino and self.mtime_ns == st.st_mtime_ns and self.size == st.st_size:
            return

        from_start = self.ino != st.st_ino or st.st_size < self.offset or self.offset == 0
        if from_start:
            self._reset()
            self.ino = st.st_ino

        try:
            with open(self.path, "rb") as handle:
                handle.seek(self.offset)
                raw = handle.read()
        except OSError:
            self._reset()
            return

        last_nl = raw.rfind(b"\n")
        if last_nl == -1:
            if from_start and raw.strip():
                self._ingest_text(raw.decode(errors="replace"), True)
                self.offset += len(raw)
        else:
            complete = raw[: last_nl + 1]
            self._ingest_text(complete.decode(errors="replace"), from_start)
            self.offset += len(complete)

        self.ino = st.st_ino
        self.mtime_ns = st.st_mtime_ns
        self.size = st.st_size

    def has_real_data(self) -> bool:
        with self.lock:
            self._sync_locked()
            return len(self.rows) > 0

    def stats(self) -> dict[str, Any]:
        with self.lock:
            self._sync_locked()
            count = len(self.rows)
            if not count:
                if DEMO_MODE:
                    now = datetime.now(timezone.utc)
                    first = now - timedelta(days=7)
                    return {
                        "rows": 10080,
                        "bytes": 624960,
                        "first": first.isoformat(),
                        "last": now.isoformat(),
                        "recent_from": (now - timedelta(hours=24)).isoformat(),
                    }
                return {
                    "rows": 0,
                    "bytes": self.size,
                    "first": None,
                    "last": None,
                    "recent_from": None,
                }
            recent_idx = max(0, count - LARGE_ROWS)
            return {
                "rows": count,
                "bytes": self.size,
                "first": self.rows[0]["t"],
                "last": self.rows[-1]["t"],
                "recent_from": self.rows[recent_idx]["t"],
            }

    def tail(self, count: int) -> list[dict[str, Any]]:
        if count < 1:
            return []
        with self.lock:
            self._sync_locked()
            if self.rows:
                return list(self.rows[-count:])
        if DEMO_MODE:
            now = datetime.now(timezone.utc)
            rows = demo_readings(now - timedelta(minutes=max(5, count * 2)), now)
            return rows[-count:]
        return []

    def between(self, start: datetime | None, end: datetime | None) -> list[dict[str, Any]]:
        start_ts = start.timestamp() if start is not None else None
        end_ts = end.timestamp() if end is not None else None
        with self.lock:
            self._sync_locked()
            if self.rows:
                if self.is_sorted:
                    lo = bisect_left(self.timestamps, start_ts) if start_ts is not None else 0
                    hi = bisect_right(self.timestamps, end_ts) if end_ts is not None else len(self.rows)
                    return list(self.rows[lo:hi])
                matched = []
                for ts, item in zip(self.timestamps, self.rows):
                    if start_ts is not None and ts < start_ts:
                        continue
                    if end_ts is not None and ts > end_ts:
                        continue
                    matched.append(item)
                return matched
        if DEMO_MODE:
            now = datetime.now(timezone.utc)
            eff_end = end or now
            eff_start = start or (eff_end - timedelta(hours=DEFAULT_HOURS))
            return demo_readings(eff_start, eff_end)
        return []


csv_cache = CsvCache(CSV_PATH)


def downsample(rows: list[dict[str, Any]], limit: int = MAX_POINTS) -> list[dict[str, Any]]:
    if len(rows) <= limit:
        return rows
    if limit < 2:
        return rows[:limit]
    step = (len(rows) - 1) / (limit - 1)
    chosen = []
    seen = set()
    for index in range(limit):
        pos = round(index * step)
        if pos not in seen:
            seen.add(pos)
            chosen.append(rows[pos])
    return chosen


def rows_to_csv(rows: list[dict[str, Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(HEADER)
    for item in rows:
        writer.writerow(
            [
                item["t"],
                "" if item["temperature_c"] is None else item["temperature_c"],
                "" if item["humidity_pct"] is None else item["humidity_pct"],
                "" if item["pressure_hpa"] is None else item["pressure_hpa"],
                "" if item["gas_ohms"] is None else item["gas_ohms"],
            ]
        )
    return buf.getvalue().encode("utf-8")


def parse_range_query(
    raw_from: str | None, raw_to: str | None
) -> tuple[datetime | None, datetime | None, str | None]:
    raw_from = (raw_from or "").strip()
    raw_to = (raw_to or "").strip()
    start = parse_ts(raw_from) if raw_from else None
    end = parse_ts(raw_to) if raw_to else None

    if raw_from and start is None:
        return None, None, "Invalid 'from' timestamp"
    if raw_to and end is None:
        return None, None, "Invalid 'to' timestamp"
    if start is not None and end is not None and start > end:
        return None, None, "'from' must be earlier than 'to'"

    if start is None or end is None:
        stats = csv_cache.stats()
        last = parse_ts(stats["last"]) if stats["last"] else datetime.now(timezone.utc)
        if end is None:
            end = last
        if start is None:
            start = end - timedelta(hours=DEFAULT_HOURS)
        if start > end:
            return None, None, "'from' must be earlier than 'to'"

    return start, end, None


def _read_logger_service_info() -> dict[str, Any]:
    info = {
        "unit": LOGGER_SERVICE,
        "active": "unknown",
        "sub": "unknown",
        "pid": None,
        "restarts": 0,
        "since": None,
    }
    try:
        proc = subprocess.run(
            [
                "systemctl",
                "show",
                LOGGER_SERVICE,
                "--no-pager",
                "-p",
                "ActiveState,SubState,MainPID,ActiveEnterTimestamp,NRestarts",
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
    for line in proc.stdout.splitlines():
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip()
        if key == "ActiveState":
            info["active"] = value or "unknown"
        elif key == "SubState":
            info["sub"] = value or "unknown"
        elif key == "MainPID":
            try:
                pid = int(value)
                info["pid"] = pid if pid > 0 else None
            except ValueError:
                pass
        elif key == "NRestarts":
            try:
                info["restarts"] = int(value)
            except ValueError:
                pass
        elif key == "ActiveEnterTimestamp" and value:
            info["since"] = value
    return info


def _read_status_file() -> dict[str, Any] | None:
    try:
        with open(STATUS_PATH, "r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def sensor_status_payload() -> dict[str, Any]:
    if DEMO_MODE and not csv_cache.has_real_data():
        tail = csv_cache.tail(1)
        latest_t = tail[-1]["t"] if tail else datetime.now(timezone.utc).isoformat()
        return demo_sensor_status(latest_t)

    service = _read_logger_service_info()
    file_status = _read_status_file()
    i2c_present = os.path.exists(f"/dev/i2c-{I2C_BUS}")
    tail = csv_cache.tail(1)
    latest_row = tail[-1] if tail else None
    latest_t = latest_row["t"] if latest_row else None
    sample_age_s = None
    if latest_t:
        stamp = parse_ts(latest_t)
        if stamp is not None:
            sample_age_s = max(0, int(round((datetime.now(timezone.utc) - stamp).total_seconds())))

    model = (file_status or {}).get("model") or "BME680"
    interval_s = (file_status or {}).get("interval_s") or 60
    detected = None
    i2c_addr = None
    chip_id = None
    heat_stable = False
    consecutive_errors = 0
    error = None
    updated_at = (file_status or {}).get("updated_at")

    svc_active = service["active"]
    if svc_active in ("activating", "reloading"):
        state = "restarting"
    elif svc_active not in ("active", "unknown"):
        state = "service_down"
        error = (file_status or {}).get("error")
    elif file_status is not None and (
        service["pid"] is None or file_status.get("pid") in (None, service["pid"])
    ):
        state = file_status.get("state") or "unknown"
        detected = file_status.get("detected")
        i2c_addr = file_status.get("i2c_addr")
        chip_id = file_status.get("chip_id")
        heat_stable = bool(file_status.get("heat_stable"))
        consecutive_errors = int(file_status.get("consecutive_errors") or 0)
        error = file_status.get("error")
    else:
        state = "starting"

    if not i2c_present and detected is not True:
        state = "not_detected"
        detected = False
        if not error:
            error = f"/dev/i2c-{I2C_BUS} not found"

    if state == "service_down":
        summary = f"Logger service {service['active']} ({service['sub']})"
    elif state == "restarting":
        summary = "Restarting logger service…"
    elif state == "starting":
        summary = f"Probing I2C-{I2C_BUS} for {model}…"
    elif detected is False or state == "not_detected":
        summary = f"{model} not detected on I2C-{I2C_BUS}"
    elif state == "error":
        summary = f"{model} read error ({consecutive_errors})"
    elif detected is True:
        addr_part = f" @ {i2c_addr}" if i2c_addr else ""
        heat_part = "Heater stable" if heat_stable else "Heater warming"
        summary = f"{model}{addr_part} · {heat_part}"
    else:
        summary = f"{model} status unavailable"

    return {
        "model": model,
        "state": state,
        "detected": detected,
        "i2c_bus": I2C_BUS,
        "i2c_bus_present": i2c_present,
        "i2c_addr": i2c_addr,
        "chip_id": chip_id,
        "heat_stable": heat_stable,
        "consecutive_errors": consecutive_errors,
        "error": error,
        "interval_s": interval_s,
        "last_sample_at": latest_t or (file_status or {}).get("last_sample_at"),
        "sample_age_s": sample_age_s,
        "updated_at": updated_at,
        "summary": summary,
        "service": service,
    }


_sensor_restart_lock = threading.Lock()
_last_sensor_restart = 0.0


def restart_sensor_service() -> tuple[int, dict[str, Any]]:
    global _last_sensor_restart
    if DEMO_MODE:
        return 200, {"ok": True, "demo": True, "sensor": sensor_status_payload()}

    with _sensor_restart_lock:
        now = time.monotonic()
        if now - _last_sensor_restart < 2.5:
            return 429, {
                "ok": False,
                "error": "Restart already in progress, wait a moment",
                "sensor": sensor_status_payload(),
            }
        _last_sensor_restart = now
        prev_pid = _read_logger_service_info().get("pid")
        cmd = (
            ["systemctl", "restart", LOGGER_SERVICE]
            if os.geteuid() == 0
            else ["sudo", "-n", "systemctl", "restart", LOGGER_SERVICE]
        )
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)
        except (OSError, subprocess.SubprocessError) as error:
            return 500, {"ok": False, "error": str(error), "sensor": sensor_status_payload()}
        if proc.returncode != 0:
            err = (proc.stderr or proc.stdout or "systemctl restart failed").strip()
            return 500, {"ok": False, "error": err, "sensor": sensor_status_payload()}

        deadline = time.monotonic() + 2.5
        status = sensor_status_payload()
        while time.monotonic() < deadline:
            svc_pid = status["service"].get("pid")
            if svc_pid and svc_pid != prev_pid and status["state"] not in ("starting", "restarting"):
                break
            time.sleep(0.2)
            status = sensor_status_payload()
        return 200, {"ok": True, "sensor": status}
