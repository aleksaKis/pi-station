"""BME680 environmental readings, CSV export, sensor diagnostics, and restart API."""

from __future__ import annotations

from datetime import timedelta
from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse, Response

from backend.collectors.environment import (
    DEFAULT_HOURS,
    LARGE_ROWS,
    MAX_POINTS,
    compute_derived_metrics,
    csv_cache,
    downsample,
    parse_range_query,
    parse_ts,
    restart_sensor_service,
    rows_to_csv,
    sensor_status_payload,
)

router = APIRouter(tags=["environment"])


@router.get("/api/latest")
def get_latest():
    tail = csv_cache.tail(2)
    latest = tail[-1] if tail else None
    previous = tail[-2] if len(tail) > 1 else None
    return {
        "latest": latest,
        "previous": previous,
        "derived": compute_derived_metrics(latest, previous),
        "sensor": sensor_status_payload(),
    }


@router.get("/api/sensor")
def get_sensor():
    return sensor_status_payload()


@router.post("/api/sensor/restart")
def post_sensor_restart():
    code, payload = restart_sensor_service()
    return JSONResponse(payload, status_code=code)


@router.get("/api/meta")
def get_meta():
    stats = csv_cache.stats()
    stats["large"] = stats["rows"] > LARGE_ROWS
    if stats["large"] and stats.get("recent_from"):
        stats["default_from"] = stats["recent_from"]
    else:
        last = parse_ts(stats["last"]) if stats["last"] else None
        stats["default_from"] = (
            (last - timedelta(hours=DEFAULT_HOURS)).isoformat() if last else None
        )
    stats["default_to"] = stats["last"]
    stats.pop("recent_from", None)
    tail = csv_cache.tail(2)
    latest = tail[-1] if tail else None
    previous = tail[-2] if len(tail) > 1 else None
    stats["latest"] = latest
    stats["previous"] = previous
    stats["derived"] = compute_derived_metrics(latest, previous)
    stats["sensor"] = sensor_status_payload()
    return stats


@router.get("/api/readings")
def get_readings(
    from_ts: str | None = Query(None, alias="from"),
    to_ts: str | None = Query(None, alias="to"),
):
    start, end, error = parse_range_query(from_ts, to_ts)
    if error:
        return JSONResponse({"error": error}, status_code=400)
    rows = csv_cache.between(start, end)
    shown = downsample(rows, MAX_POINTS)
    return {
        "from": start.isoformat() if start else None,
        "to": end.isoformat() if end else None,
        "matched": len(rows),
        "shown": len(shown),
        "downsampled": len(shown) < len(rows),
        "readings": shown,
    }


@router.get("/api/readings.csv")
def export_readings_csv(
    from_ts: str | None = Query(None, alias="from"),
    to_ts: str | None = Query(None, alias="to"),
):
    if not (from_ts or "").strip() and not (to_ts or "").strip():
        rows = csv_cache.between(None, None)
    else:
        start, end, error = parse_range_query(from_ts, to_ts)
        if error:
            return JSONResponse({"error": error}, status_code=400)
        rows = csv_cache.between(start, end)
    body = rows_to_csv(rows)
    return Response(
        content=body,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="pi-station-readings.csv"',
            "Cache-Control": "no-store",
        },
    )
