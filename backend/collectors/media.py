"""MediaMTX WHEP signaling helpers, NVR recordings browser, and HTTP 206 MP4 clip cache."""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

from backend.collectors.environment import num, parse_ts
from backend.config import (
    DEMO_MODE,
    MEDIAMTX_CONFIG,
    PLAYBACK_CACHE_DIR,
    PLAYBACK_CACHE_MAX_BYTES,
    PLAYBACK_CACHE_TTL_S,
    PLAYBACK_URL,
    RECORDINGS_DIR,
    RECORDINGS_PATH,
    WHEP_URL,
)
from backend.demo import demo_recordings_payload

WHEP_SESSION_RE = re.compile(r"^[A-Za-z0-9._-]+$")
RECORDING_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+\.mp4$")
RECORDING_TS_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2})-(\d+)$")
STREAM_CHUNK_BYTES = 65536
MAX_PLAYBACK_DURATION_S = 14400


def rewrite_whep_location(location: str | None) -> str | None:
    if not location:
        return None
    loc_path = urlparse(location).path.rstrip("/")
    upstream_prefix = urlparse(WHEP_URL).path.rstrip("/") + "/"
    if loc_path.startswith(upstream_prefix):
        session_id = loc_path[len(upstream_prefix) :]
    else:
        session_id = loc_path.rsplit("/", 1)[-1]
    if session_id and WHEP_SESSION_RE.match(session_id):
        return "/api/whep/" + session_id
    return None


def whep_target_url(session_id: str | None = None) -> str | None:
    if session_id is None:
        return WHEP_URL
    if session_id and WHEP_SESSION_RE.match(session_id):
        return WHEP_URL.rstrip("/") + "/" + session_id
    return None


def read_recording_config() -> dict[str, Any]:
    retention = os.environ.get("RECORDINGS_RETENTION", "").strip() or None
    segment_duration = None
    try:
        with open(MEDIAMTX_CONFIG, "r", encoding="utf-8") as handle:
            for line in handle:
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                if retention is None and stripped.startswith("recordDeleteAfter:"):
                    val = stripped.split(":", 1)[1].strip().strip("\"'")
                    if val:
                        retention = val
                elif segment_duration is None and stripped.startswith("recordSegmentDuration:"):
                    val = stripped.split(":", 1)[1].strip().strip("\"'")
                    if val:
                        segment_duration = val
    except OSError:
        pass
    return {
        "retention": retention,
        "segment_duration": segment_duration,
        "path": RECORDINGS_PATH,
    }


def parse_recording_filename_ts(name: str) -> datetime | None:
    stem = name[:-4] if name.endswith(".mp4") else name
    match = RECORDING_TS_RE.match(stem)
    if not match:
        return None
    date_part, time_part, frac_part = match.groups()
    micro = int(frac_part[:6].ljust(6, "0"))
    local_tz = datetime.now().astimezone().tzinfo
    try:
        return datetime.strptime(f"{date_part} {time_part}", "%Y-%m-%d %H-%M-%S").replace(
            microsecond=micro, tzinfo=local_tz
        )
    except ValueError:
        return None


def list_playback_spans() -> tuple[list[dict[str, Any]], bool, str | None]:
    url = PLAYBACK_URL.rstrip("/") + "/list?" + urlencode({"path": RECORDINGS_PATH})
    try:
        with urlopen(Request(url, method="GET"), timeout=5) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
    except HTTPError as error:
        if error.code == 404:
            return [], True, None
        return [], False, f"Playback server HTTP {error.code}"
    except (URLError, OSError, ValueError) as error:
        return [], False, str(getattr(error, "reason", error))

    spans: list[dict[str, Any]] = []
    if isinstance(raw, list):
        for item in raw:
            start_raw = item.get("start")
            dur = num(item.get("duration"))
            start_dt = parse_ts(start_raw) if start_raw else None
            if start_dt is None or dur is None or dur <= 0:
                continue
            end_dt = start_dt + timedelta(seconds=dur)
            spans.append(
                {
                    "start": start_dt.isoformat(),
                    "end": end_dt.isoformat(),
                    "duration_s": round(dur, 3),
                }
            )
    spans.sort(key=lambda s: s["start"])
    return spans, True, None


def list_recording_segments():
    segments: list[dict[str, Any]] = []
    total_bytes = 0
    now_ts = time.time()
    try:
        entries = list(os.scandir(RECORDINGS_DIR))
    except OSError:
        entries = []

    for entry in entries:
        if not entry.is_file() or not RECORDING_NAME_RE.match(entry.name):
            continue
        try:
            st = entry.stat()
        except OSError:
            continue
        total_bytes += st.st_size
        start_dt = parse_recording_filename_ts(entry.name)
        mtime_dt = datetime.fromtimestamp(st.st_mtime, tz=timezone.utc)
        if start_dt is not None:
            start_utc = start_dt.astimezone(timezone.utc)
            duration_s = max(0.0, st.st_mtime - start_utc.timestamp())
            start_iso = start_utc.isoformat()
        else:
            start_iso = mtime_dt.isoformat()
            duration_s = None
        is_active = (now_ts - st.st_mtime) < 15.0
        segments.append(
            {
                "name": entry.name,
                "start": start_iso,
                "end": mtime_dt.isoformat(),
                "mtime": mtime_dt.isoformat(),
                "size_bytes": st.st_size,
                "duration_s": round(duration_s, 1) if duration_s is not None else None,
                "is_active": is_active,
            }
        )

    segments.sort(key=lambda s: s["start"], reverse=True)

    disk = None
    stat_target = RECORDINGS_DIR if os.path.isdir(RECORDINGS_DIR) else "/"
    try:
        vfs = os.statvfs(stat_target)
        disk_total = vfs.f_frsize * vfs.f_blocks
        disk_free = vfs.f_frsize * vfs.f_bavail
        disk_used = max(0, disk_total - (vfs.f_frsize * vfs.f_bfree))
        disk = {
            "total_bytes": disk_total,
            "used_bytes": disk_used,
            "free_bytes": disk_free,
            "used_pct": round((disk_used / disk_total) * 100.0, 1) if disk_total else 0.0,
        }
    except OSError:
        pass

    return segments, total_bytes, disk


def recordings_payload() -> dict[str, Any]:
    if DEMO_MODE and not os.path.isdir(RECORDINGS_DIR):
        return demo_recordings_payload()
    spans, playback_ok, playback_err = list_playback_spans()
    segments, total_bytes, disk = list_recording_segments()
    total_duration_s = (
        sum(s["duration_s"] for s in spans)
        if spans
        else sum(s["duration_s"] or 0.0 for s in segments)
    )
    oldest = spans[0]["start"] if spans else (segments[-1]["start"] if segments else None)
    newest = spans[-1]["end"] if spans else (segments[0]["end"] if segments else None)
    return {
        "now": datetime.now(timezone.utc).isoformat(),
        "playback_available": playback_ok,
        "playback_error": playback_err,
        "config": read_recording_config(),
        "storage": {
            "recordings_bytes": total_bytes,
            "segment_count": len(segments),
            "total_duration_s": round(total_duration_s, 1),
            "oldest": oldest,
            "newest": newest,
            "disk": disk,
        },
        "spans": spans,
        "segments": segments,
        "demo": False,
    }


def resolve_recording_file(name: str) -> str | None:
    if not name or not RECORDING_NAME_RE.match(name):
        return None
    base = os.path.realpath(RECORDINGS_DIR)
    candidate = os.path.realpath(os.path.join(base, name))
    if os.path.dirname(candidate) != base or not os.path.isfile(candidate):
        return None
    return candidate


def parse_byte_range(header_value: str | None, total_size: int):
    if not header_value:
        return None
    text = header_value.strip()
    if not text.lower().startswith("bytes="):
        return "invalid"
    spec = text[6:].split(",", 1)[0].strip()
    if "-" not in spec:
        return "invalid"
    raw_start, raw_end = spec.split("-", 1)
    try:
        if raw_start == "":
            suffix = int(raw_end)
            if suffix <= 0:
                return "invalid"
            start = max(0, total_size - suffix)
            end = total_size - 1
        else:
            start = int(raw_start)
            end = int(raw_end) if raw_end != "" else total_size - 1
    except ValueError:
        return "invalid"
    if start < 0 or start >= total_size or end < start:
        return "invalid"
    end = min(end, total_size - 1)
    return (start, end)


class PlaybackClipCache:
    """Bounded tmpfs-backed MP4 clip cache enabling HTTP 206 byte-range seeking."""

    def __init__(self, cache_dir: str, max_bytes: int, ttl_s: int) -> None:
        self.cache_dir = cache_dir
        self.max_bytes = max_bytes
        self.ttl_s = ttl_s
        self._meta_lock = threading.Lock()
        self._key_locks: dict[str, threading.Lock] = {}
        self._access: dict[str, float] = {}

    def init_clean(self) -> None:
        try:
            os.makedirs(self.cache_dir, exist_ok=True)
            for entry in os.scandir(self.cache_dir):
                if entry.is_file():
                    try:
                        os.unlink(entry.path)
                    except OSError:
                        pass
        except OSError:
            pass

    def _get_key_lock(self, key: str) -> threading.Lock:
        with self._meta_lock:
            lock = self._key_locks.get(key)
            if lock is None:
                lock = threading.Lock()
                self._key_locks[key] = lock
            return lock

    def _clip_path(self, key: str) -> str:
        return os.path.join(self.cache_dir, key + ".mp4")

    def _prune_locked(self, keep_key: str | None = None) -> None:
        now = time.time()
        entries = []
        total = 0
        try:
            for entry in os.scandir(self.cache_dir):
                if not entry.is_file() or not entry.name.endswith(".mp4"):
                    continue
                key = entry.name[:-4]
                try:
                    st = entry.stat()
                except OSError:
                    continue
                last_used = self._access.get(key, st.st_mtime)
                if key != keep_key and (now - last_used) > self.ttl_s:
                    try:
                        os.unlink(entry.path)
                    except OSError:
                        pass
                    self._access.pop(key, None)
                    continue
                total += st.st_size
                entries.append((last_used, key, entry.path, st.st_size))
        except OSError:
            return

        if total <= self.max_bytes:
            return
        entries.sort(key=lambda item: item[0])
        for _, key, fpath, size in entries:
            if total <= self.max_bytes:
                break
            if key == keep_key:
                continue
            try:
                os.unlink(fpath)
                total -= size
            except OSError:
                pass
            self._access.pop(key, None)

    def get_or_fetch(self, start_iso: str, duration_s: float, fmt: str):
        os.makedirs(self.cache_dir, exist_ok=True)
        raw_key = f"{RECORDINGS_PATH}|{start_iso}|{duration_s:.3f}|{fmt}"
        key = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()[:24]
        final_path = self._clip_path(key)

        lock = self._get_key_lock(key)
        with lock:
            if os.path.isfile(final_path):
                try:
                    if os.path.getsize(final_path) > 0:
                        with self._meta_lock:
                            self._access[key] = time.time()
                        return final_path, None, None
                except OSError:
                    pass

            params = {
                "path": RECORDINGS_PATH,
                "start": start_iso,
                "duration": f"{duration_s:.3f}",
                "format": fmt,
            }
            target_url = PLAYBACK_URL.rstrip("/") + "/get?" + urlencode(params)
            tmp_path = os.path.join(self.cache_dir, f".{key}.{threading.get_ident()}.tmp")
            try:
                with urlopen(Request(target_url, method="GET"), timeout=60) as upstream:
                    total_written = 0
                    with open(tmp_path, "wb") as out:
                        while True:
                            chunk = upstream.read(STREAM_CHUNK_BYTES)
                            if not chunk:
                                break
                            out.write(chunk)
                            total_written += len(chunk)
                if total_written <= 0:
                    try:
                        os.unlink(tmp_path)
                    except OSError:
                        pass
                    return None, 404, "No footage available for requested range"
                os.replace(tmp_path, final_path)
            except HTTPError as error:
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass
                detail = error.read().decode("utf-8", errors="replace").strip()
                return None, error.code, detail or f"Playback HTTP {error.code}"
            except (URLError, OSError) as error:
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass
                return None, 502, str(getattr(error, "reason", error))

            with self._meta_lock:
                self._access[key] = time.time()
                self._prune_locked(keep_key=key)
            return final_path, None, None


playback_cache = PlaybackClipCache(
    PLAYBACK_CACHE_DIR, PLAYBACK_CACHE_MAX_BYTES, PLAYBACK_CACHE_TTL_S
)
