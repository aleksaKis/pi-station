"""Host telemetry, rolling history, processes, alerts, and live WebSocket endpoints."""

from __future__ import annotations

import asyncio
from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse

from backend.collectors.environment import compute_derived_metrics, csv_cache, sensor_status_payload
from backend.collectors.system import compute_alerts, host_sampler, list_top_processes
from backend.config import DEMO_MODE, ENABLE_POWER_ACTIONS, ENABLE_SERVICE_ACTIONS, HOST_SAMPLE_INTERVAL, config_store

router = APIRouter(tags=["telemetry"])


@router.get("/api/host")
def get_host():
    try:
        return host_sampler.get_snapshot()
    except (OSError, ValueError) as exc:
        return JSONResponse({"error": str(exc)}, status_code=500)


@router.get("/api/telemetry/history")
def get_telemetry_history():
    return {
        "history": host_sampler.get_history(),
        "interval_s": HOST_SAMPLE_INTERVAL,
    }


@router.get("/api/processes")
def get_processes(limit: int = Query(25, ge=5, le=100)):
    return {"processes": list_top_processes(limit=limit), "demo": DEMO_MODE}


@router.get("/api/alerts")
def get_alerts():
    host = host_sampler.get_snapshot()
    sensor = sensor_status_payload()
    tail = csv_cache.tail(2)
    latest = tail[-1] if tail else None
    return {"alerts": compute_alerts(host, sensor=sensor, latest_reading=latest)}


@router.get("/api/info")
def get_app_info():
    cfg = config_store.get()
    return {
        "name": "pi-station",
        "station_name": cfg.get("station_name", "Pi Station"),
        "location": cfg.get("location", ""),
        "version": "2.0.0",
        "demo": DEMO_MODE,
        "power_actions_enabled": ENABLE_POWER_ACTIONS,
        "service_actions_enabled": ENABLE_SERVICE_ACTIONS,
    }


@router.websocket("/ws/telemetry")
async def ws_telemetry(websocket: WebSocket):
    await websocket.accept()
    try:
        tick = 0
        while True:
            host = await asyncio.to_thread(host_sampler.get_snapshot)
            history = host_sampler.get_history()
            payload = {
                "type": "telemetry",
                "host": host,
                "history": history[-90:],
            }
            if tick % 3 == 0:
                tail = await asyncio.to_thread(csv_cache.tail, 2)
                latest = tail[-1] if tail else None
                previous = tail[-2] if len(tail) > 1 else None
                sensor = await asyncio.to_thread(sensor_status_payload)
                payload["environment"] = {
                    "latest": latest,
                    "previous": previous,
                    "derived": compute_derived_metrics(latest, previous),
                    "sensor": sensor,
                }
                payload["alerts"] = compute_alerts(host, sensor=sensor, latest_reading=latest)
            await websocket.send_json(payload)
            tick += 1
            await asyncio.sleep(max(1.0, HOST_SAMPLE_INTERVAL))
    except (WebSocketDisconnect, RuntimeError):
        pass
