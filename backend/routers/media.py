"""MediaMTX WHEP proxy and HTTP 206 NVR recordings playback endpoints."""

from __future__ import annotations

import asyncio
import os
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse

from backend.collectors.environment import parse_ts
from backend.collectors.media import (
    MAX_PLAYBACK_DURATION_S,
    STREAM_CHUNK_BYTES,
    parse_byte_range,
    playback_cache,
    recordings_payload,
    resolve_recording_file,
    rewrite_whep_location,
    whep_target_url,
)
from backend.config import PLAYBACK_CACHE_MAX_DURATION_S, PLAYBACK_URL, RECORDINGS_PATH

router = APIRouter(tags=["media"])
MAX_WHEP_BODY = 65536


def _serve_local_mp4(request: Request, file_path: str, download_name: str | None = None, head_only: bool = False):
    try:
        total_size = os.path.getsize(file_path)
    except OSError:
        return JSONResponse({"error": "Recording file not found"}, status_code=404)

    range_header = request.headers.get("range")
    byte_range = parse_byte_range(range_header, total_size) if range_header else None
    if byte_range == "invalid":
        return Response(
            status_code=416,
            headers={"Content-Range": f"bytes */{total_size}", "Content-Length": "0"},
        )

    headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
    }
    if download_name:
        headers["Content-Disposition"] = f'attachment; filename="{download_name}"'

    if byte_range is not None:
        start, end = byte_range
        length = end - start + 1
        status = 206
        headers["Content-Range"] = f"bytes {start}-{end}/{total_size}"
    else:
        start, end = 0, total_size - 1
        length = total_size
        status = 200

    headers["Content-Length"] = str(length)
    if head_only or length == 0:
        return Response(status_code=status, media_type="video/mp4", headers=headers)

    def _iter_file():
        with open(file_path, "rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(STREAM_CHUNK_BYTES, remaining))
                if not chunk:
                    break
                yield chunk
                remaining -= len(chunk)

    return StreamingResponse(_iter_file(), status_code=status, media_type="video/mp4", headers=headers)


async def _proxy_whep(request: Request, method: str, target_url: str):
    body = b""
    if method in ("POST", "PATCH"):
        body = await request.body()
        if len(body) > MAX_WHEP_BODY:
            return JSONResponse({"error": "Payload too large"}, status_code=413)

    headers = {}
    ctype = request.headers.get("content-type")
    if ctype:
        headers["Content-Type"] = ctype
    elif method == "POST":
        headers["Content-Type"] = "application/sdp"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            upstream = await client.request(method, target_url, content=body if body else None, headers=headers)
    except httpx.HTTPError as exc:
        return JSONResponse({"error": str(exc)}, status_code=502)

    if method == "DELETE" and upstream.status_code == 404:
        return Response(status_code=204, headers={"Cache-Control": "no-store"})

    resp_headers = {"Cache-Control": "no-store"}
    loc = rewrite_whep_location(upstream.headers.get("location"))
    if loc:
        resp_headers["Location"] = loc
    media_type = upstream.headers.get("content-type", "application/sdp")
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type=media_type if upstream.content else None,
        headers=resp_headers,
    )


@router.post("/api/whep")
async def whep_create(request: Request):
    target = whep_target_url(None)
    assert target is not None
    return await _proxy_whep(request, "POST", target)


@router.patch("/api/whep/{session_id}")
async def whep_patch(session_id: str, request: Request):
    target = whep_target_url(session_id)
    if not target:
        return JSONResponse({"error": "Invalid session"}, status_code=404)
    return await _proxy_whep(request, "PATCH", target)


@router.delete("/api/whep/{session_id}")
async def whep_delete(session_id: str, request: Request):
    target = whep_target_url(session_id)
    if not target:
        return JSONResponse({"error": "Invalid session"}, status_code=404)
    return await _proxy_whep(request, "DELETE", target)


@router.get("/api/recordings")
def get_recordings():
    return recordings_payload()


@router.api_route("/api/recordings/file/{name}", methods=["GET", "HEAD"])
def get_recording_file(
    name: str,
    request: Request,
    download: str = Query(""),
):
    file_path = resolve_recording_file(name)
    if not file_path:
        return JSONResponse({"error": "Recording not found"}, status_code=404)
    dl = download.strip().lower() in ("1", "true", "yes")
    return _serve_local_mp4(
        request,
        file_path,
        download_name=name if dl else None,
        head_only=request.method == "HEAD",
    )


@router.api_route("/api/recordings/playback", methods=["GET", "HEAD"])
async def get_recording_playback(
    request: Request,
    start: str = Query(""),
    duration: str = Query(""),
    fmt: str = Query("mp4", alias="format"),
    download: str = Query(""),
):
    raw_start = start.strip().replace(" ", "+")
    start_dt = parse_ts(raw_start)
    if start_dt is None:
        return JSONResponse({"error": "Invalid or missing start timestamp"}, status_code=400)
    try:
        duration_s = float(duration.strip())
    except ValueError:
        return JSONResponse({"error": "Invalid or missing duration"}, status_code=400)
    if duration_s <= 0 or duration_s > MAX_PLAYBACK_DURATION_S:
        return JSONResponse(
            {"error": f"Duration must be between 1 and {MAX_PLAYBACK_DURATION_S} seconds"},
            status_code=400,
        )
    fmt_clean = fmt.strip().lower()
    if fmt_clean not in ("mp4", "fmp4"):
        return JSONResponse({"error": "Format must be mp4 or fmp4"}, status_code=400)

    dl = download.strip().lower() in ("1", "true", "yes")
    head_only = request.method == "HEAD"
    start_iso = start_dt.isoformat()
    stamp = start_dt.astimezone().strftime("%Y-%m-%d_%H-%M-%S")
    dl_name = f"{RECORDINGS_PATH}_{stamp}_{int(round(duration_s))}s.mp4" if dl else None

    if duration_s <= PLAYBACK_CACHE_MAX_DURATION_S and (not dl or not head_only):
        cached_path, err_status, err_msg = await asyncio.to_thread(
            playback_cache.get_or_fetch, start_iso, duration_s, fmt_clean
        )
        if err_status is not None or not cached_path:
            return JSONResponse({"error": err_msg or "Playback failed"}, status_code=err_status or 502)
        return _serve_local_mp4(request, cached_path, download_name=dl_name, head_only=head_only)

    if head_only:
        return Response(status_code=200, media_type="video/mp4", headers={"Cache-Control": "no-store"})

    params = {
        "path": RECORDINGS_PATH,
        "start": start_iso,
        "duration": f"{duration_s:.3f}",
        "format": fmt_clean,
    }
    target_url = PLAYBACK_URL.rstrip("/") + "/get?" + urlencode(params)
    headers = {"Cache-Control": "no-store"}
    if dl_name:
        headers["Content-Disposition"] = f'attachment; filename="{dl_name}"'

    async def _stream_upstream():
        async with httpx.AsyncClient(timeout=60.0) as client:
            async with client.stream("GET", target_url) as resp:
                async for chunk in resp.aiter_bytes(STREAM_CHUNK_BYTES):
                    yield chunk

    return StreamingResponse(_stream_upstream(), media_type="video/mp4", headers=headers)
