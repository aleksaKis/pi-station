#!/usr/bin/env python3
"""Pi Station entrypoint — launches FastAPI + WebSocket telemetry server via Uvicorn."""

from __future__ import annotations

import os
import uvicorn

from backend.config import DEMO_MODE, HOST, PORT


def main() -> None:
    mode = "DEMO" if DEMO_MODE else "LIVE"
    print(f"pi-station v2.0.0 [{mode}] listening on http://{HOST}:{PORT}", flush=True)
    uvicorn.run(
        "backend.app:app",
        host=HOST,
        port=PORT,
        log_level=os.environ.get("LOG_LEVEL", "info").lower(),
        proxy_headers=True,
        forwarded_allow_ips="*",
    )


if __name__ == "__main__":
    main()
