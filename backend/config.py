"""Configuration, environment defaults, and persistent JSON store for Pi Station."""

from __future__ import annotations

import json
import os
import platform
import threading
import uuid
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("PI_STATION_DATA", str(ROOT_DIR / "data")))
CONFIG_PATH = DATA_DIR / "config.json"
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

CSV_PATH = os.environ.get("BME_CSV", str(DATA_DIR / "readings.csv"))
STATUS_PATH = os.environ.get(
    "BME_STATUS", str(Path(CSV_PATH).parent / "sensor_status.json")
)
LOGGER_SERVICE = os.environ.get("LOGGER_SERVICE", "bme680-logger.service")
I2C_BUS = int(os.environ.get("BME_I2C_BUS", "1"))

WHEP_URL = os.environ.get("WHEP_URL", "http://127.0.0.1:8889/cam/whep")
RECORDINGS_DIR = os.environ.get("RECORDINGS_DIR", "/var/lib/mediamtx/recordings/cam")
PLAYBACK_URL = os.environ.get("PLAYBACK_URL", "http://127.0.0.1:9996")
RECORDINGS_PATH = os.environ.get("RECORDINGS_PATH", "cam")
MEDIAMTX_CONFIG = os.environ.get("MEDIAMTX_CONFIG", "/etc/mediamtx.yml")

HOST = os.environ.get("DASH_HOST", "0.0.0.0")
PORT = int(os.environ.get("DASH_PORT", "8090"))
HOST_SAMPLE_INTERVAL = float(os.environ.get("HOST_SAMPLE_INTERVAL", "1.5"))
HISTORY_SIZE = int(os.environ.get("TELEMETRY_HISTORY_SIZE", "180"))

PLAYBACK_CACHE_DIR = os.environ.get(
    "PLAYBACK_CACHE_DIR", "/tmp/pi-station-playback-cache"
)
PLAYBACK_CACHE_MAX_BYTES = int(
    os.environ.get("PLAYBACK_CACHE_MAX_BYTES", str(1024 * 1024 * 1024))
)
PLAYBACK_CACHE_TTL_S = int(os.environ.get("PLAYBACK_CACHE_TTL_S", "600"))
PLAYBACK_CACHE_MAX_DURATION_S = int(
    os.environ.get("PLAYBACK_CACHE_MAX_DURATION_S", "3700")
)

ENABLE_POWER_ACTIONS = os.environ.get("ENABLE_POWER_ACTIONS", "0").lower() in (
    "1",
    "true",
    "yes",
)
ENABLE_SERVICE_ACTIONS = os.environ.get("ENABLE_SERVICE_ACTIONS", "1").lower() in (
    "1",
    "true",
    "yes",
)

_raw_demo = os.environ.get("DEMO_MODE", "").strip().lower()
if _raw_demo in ("1", "true", "yes"):
    DEMO_MODE = True
elif _raw_demo in ("0", "false", "no"):
    DEMO_MODE = False
else:
    # Auto-enable realistic demo mode on non-Linux hosts (e.g., macOS dev machines)
    DEMO_MODE = platform.system() != "Linux" or not os.path.exists("/proc/stat")


DEFAULT_CONFIG: dict[str, Any] = {
    "station_name": "Pi Station",
    "location": "Home Lab Rack 01",
    "thresholds": {
        "cpu_temp_warn_c": 70.0,
        "cpu_temp_crit_c": 80.0,
        "cpu_pct_warn": 85.0,
        "mem_pct_warn": 85.0,
        "disk_pct_warn": 85.0,
        "gas_ohms_warn": 50000.0,
    },
    "tracked_services": [
        "pi-station.service",
        "bme680-logger.service",
        "mediamtx.service",
        "docker.service",
        "k3s.service",
        "tailscaled.service",
        "ssh.service",
        "pihole-FTL.service",
        "nginx.service",
        "caddy.service",
    ],
    "bookmarks": [
        {
            "id": "bm-pihole",
            "name": "Pi-hole DNS",
            "url": "http://pi.hole/admin",
            "category": "Network",
            "icon": "shield",
            "description": "Local DNS sinkhole & ad blocker",
        },
        {
            "id": "bm-homeassistant",
            "name": "Home Assistant",
            "url": "http://homeassistant.local:8123",
            "category": "Automation",
            "icon": "home",
            "description": "Smart home automation hub",
        },
        {
            "id": "bm-jellyfin",
            "name": "Jellyfin Media",
            "url": "http://raspberrypi.local:8096",
            "category": "Media",
            "icon": "film",
            "description": "Self-hosted media streaming",
        },
        {
            "id": "bm-portainer",
            "name": "Portainer",
            "url": "http://raspberrypi.local:9000",
            "category": "Infrastructure",
            "icon": "box",
            "description": "Container management UI",
        },
        {
            "id": "bm-syncthing",
            "name": "Syncthing",
            "url": "http://raspberrypi.local:8384",
            "category": "Storage",
            "icon": "folder",
            "description": "Continuous peer-to-peer file sync",
        },
        {
            "id": "bm-tailscale",
            "name": "Tailscale Admin",
            "url": "https://login.tailscale.com/admin/machines",
            "category": "Network",
            "icon": "globe",
            "description": "Mesh VPN tailnet console",
        },
    ],
    "wol_devices": [
        {
            "id": "wol-nas",
            "name": "TrueNAS Vault",
            "mac": "A8:A1:59:3C:14:9B",
            "ip": "192.168.1.50",
            "broadcast": "255.255.255.255",
            "port": 9,
        },
        {
            "id": "wol-workstation",
            "name": "Dev Workstation",
            "mac": "D8:BB:C1:82:4E:07",
            "ip": "192.168.1.102",
            "broadcast": "255.255.255.255",
            "port": 9,
        },
    ],
}


class ConfigStore:
    """Thread-safe JSON-backed configuration store in data/config.json."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self._data: dict[str, Any] = self._load()

    def _deep_merge(self, base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
        result = dict(base)
        for key, value in override.items():
            if isinstance(value, dict) and isinstance(result.get(key), dict):
                result[key] = self._deep_merge(result[key], value)
            else:
                result[key] = value
        return result

    def _load(self) -> dict[str, Any]:
        default_copy = json.loads(json.dumps(DEFAULT_CONFIG))
        if not self.path.exists():
            return default_copy
        try:
            with self.path.open("r", encoding="utf-8") as handle:
                loaded = json.load(handle)
            if isinstance(loaded, dict):
                return self._deep_merge(default_copy, loaded)
        except (OSError, ValueError):
            pass
        return default_copy

    def _save_locked(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".json.tmp")
        with tmp.open("w", encoding="utf-8") as handle:
            json.dump(self._data, handle, indent=2)
        os.replace(tmp, self.path)

    def get(self) -> dict[str, Any]:
        with self._lock:
            return json.loads(json.dumps(self._data))

    def update(self, patch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._data = self._deep_merge(self._data, patch)
            self._save_locked()
            return json.loads(json.dumps(self._data))

    def add_bookmark(self, item: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            entry = dict(item)
            entry["id"] = entry.get("id") or f"bm-{uuid.uuid4().hex[:8]}"
            self._data.setdefault("bookmarks", []).append(entry)
            self._save_locked()
            return entry

    def delete_bookmark(self, bookmark_id: str) -> bool:
        with self._lock:
            items = self._data.get("bookmarks", [])
            new_items = [b for b in items if b.get("id") != bookmark_id]
            if len(new_items) == len(items):
                return False
            self._data["bookmarks"] = new_items
            self._save_locked()
            return True

    def add_wol_device(self, item: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            entry = dict(item)
            entry["id"] = entry.get("id") or f"wol-{uuid.uuid4().hex[:8]}"
            self._data.setdefault("wol_devices", []).append(entry)
            self._save_locked()
            return entry

    def delete_wol_device(self, device_id: str) -> bool:
        with self._lock:
            items = self._data.get("wol_devices", [])
            new_items = [d for d in items if d.get("id") != device_id]
            if len(new_items) == len(items):
                return False
            self._data["wol_devices"] = new_items
            self._save_locked()
            return True


config_store = ConfigStore(CONFIG_PATH)
