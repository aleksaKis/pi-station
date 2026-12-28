"""Pi Station FastAPI application: APIs, WebSocket telemetry, and SPA static host."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.collectors.media import playback_cache
from backend.collectors.system import host_sampler
from backend.config import FRONTEND_DIST
from backend.routers import environment, homelab, media, telemetry, tools

FAVICON_SVG = (
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>"
    "<rect width='32' height='32' rx='6' fill='#09090b'/>"
    "<rect x='1' y='1' width='30' height='30' rx='5' fill='none' stroke='#27272a' stroke-width='1.5'/>"
    "<path d='M6 18 L11 18 L13.5 10.5 L17.5 22 L20.5 15 L26 15' fill='none' stroke='#f4f4f5' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'/>"
    "</svg>"
).encode("utf-8")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    playback_cache.init_clean()
    host_sampler.start()
    yield


app = FastAPI(
    title="Pi Station",
    description="Precision Telemetry, Environmental Monitoring, NVR Camera & Home Server Command Deck for Raspberry Pi",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(telemetry.router)
app.include_router(environment.router)
app.include_router(media.router)
app.include_router(homelab.router)
app.include_router(tools.router)


@app.get("/favicon.svg", include_in_schema=False)
@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return Response(
        content=FAVICON_SVG,
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=86400"},
    )


if (FRONTEND_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str):
    if full_path.startswith("api/") or full_path.startswith("ws/"):
        return Response(status_code=404)
    index_file = FRONTEND_DIST / "index.html"
    if full_path:
        candidate = (FRONTEND_DIST / full_path).resolve()
        try:
            candidate.relative_to(FRONTEND_DIST.resolve())
            if candidate.is_file():
                return FileResponse(str(candidate))
        except ValueError:
            pass
    if index_file.is_file():
        return FileResponse(str(index_file), headers={"Cache-Control": "no-store"})
    return HTMLResponse(
        """<!doctype html>
<html><body style="background:#070908;color:#e4ebe6;font-family:monospace;padding:3rem">
<h2 style="color:#c8ff2e">Pi Station API is running</h2>
<p>Frontend bundle not built yet. Run <code>cd frontend &amp;&amp; npm install &amp;&amp; npm run build</code>, or start the Vite dev server with <code>npm run dev</code>.</p>
<p>Interactive API docs: <a style="color:#ffb020" href="/docs">/docs</a></p>
</body></html>""",
        status_code=200,
    )
