"""Configuration, bookmarks launchpad, Wake-on-LAN, ping, and safe power endpoints."""

from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from backend.collectors.network_tools import (
    invalidate_bookmark_status_cache,
    ping_host,
    probe_bookmarks,
    send_wol,
    trigger_power_action,
)
from backend.config import config_store
from backend.models import (
    BookmarkCreateModel,
    ConfigUpdateModel,
    PingRequestModel,
    PowerActionModel,
    WolDeviceCreateModel,
)

router = APIRouter(tags=["tools"])


@router.get("/api/config")
def get_config():
    return config_store.get()


@router.put("/api/config")
def update_config(body: ConfigUpdateModel):
    patch = body.model_dump(exclude_none=True)
    return config_store.update(patch)


@router.get("/api/bookmarks")
def get_bookmarks():
    return {"bookmarks": config_store.get().get("bookmarks", [])}


@router.get("/api/bookmarks/status")
async def get_bookmarks_status():
    bookmarks = config_store.get().get("bookmarks", [])
    statuses = await probe_bookmarks(bookmarks)
    return {"statuses": statuses}


@router.post("/api/bookmarks")
def create_bookmark(body: BookmarkCreateModel):
    created = config_store.add_bookmark(body.model_dump())
    invalidate_bookmark_status_cache()
    return JSONResponse(created, status_code=201)


@router.delete("/api/bookmarks/{bookmark_id}")
def delete_bookmark(bookmark_id: str):
    ok = config_store.delete_bookmark(bookmark_id)
    if not ok:
        return JSONResponse({"error": "Bookmark not found"}, status_code=404)
    invalidate_bookmark_status_cache()
    return {"ok": True}


@router.get("/api/wol")
def get_wol_devices():
    return {"devices": config_store.get().get("wol_devices", [])}


@router.post("/api/wol")
def create_wol_device(body: WolDeviceCreateModel):
    created = config_store.add_wol_device(body.model_dump())
    return JSONResponse(created, status_code=201)


@router.delete("/api/wol/{device_id}")
def delete_wol_device(device_id: str):
    ok = config_store.delete_wol_device(device_id)
    if not ok:
        return JSONResponse({"error": "WoL device not found"}, status_code=404)
    return {"ok": True}


@router.post("/api/wol/{device_id}/wake")
def wake_device(device_id: str):
    devices = config_store.get().get("wol_devices", [])
    target = next((d for d in devices if d.get("id") == device_id), None)
    if not target:
        return JSONResponse({"error": "Device not found"}, status_code=404)
    ok, msg = send_wol(
        target["mac"],
        broadcast=target.get("broadcast", "255.255.255.255"),
        port=int(target.get("port", 9)),
    )
    return JSONResponse({"ok": ok, "message": msg, "device": target}, status_code=200 if ok else 400)


@router.post("/api/network/ping")
def run_ping(body: PingRequestModel):
    return ping_host(body.host)


@router.post("/api/system/power")
def post_power(body: PowerActionModel):
    code, payload = trigger_power_action(body.action, body.confirm)
    return JSONResponse(payload, status_code=code)
