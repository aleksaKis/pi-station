"""Systemd services and Docker container management endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

from backend.collectors.docker import container_action, container_logs, list_containers
from backend.collectors.services import list_services, read_service_logs, service_action

router = APIRouter(tags=["homelab"])


@router.get("/api/services")
def get_services():
    return list_services()


@router.get("/api/services/{unit}/logs")
def get_service_logs(unit: str, lines: int = Query(120, ge=10, le=500)):
    code, payload = read_service_logs(unit, lines=lines)
    return JSONResponse(payload, status_code=code)


@router.post("/api/services/{unit}/{action}")
def post_service_action(unit: str, action: str):
    code, payload = service_action(unit, action)
    return JSONResponse(payload, status_code=code)


@router.get("/api/docker/containers")
def get_docker_containers(refresh: bool = Query(False)):
    return list_containers(force=refresh)


@router.get("/api/docker/containers/{container_id}/logs")
def get_docker_logs(container_id: str, tail: int = Query(120, ge=10, le=400)):
    code, payload = container_logs(container_id, tail=tail)
    return JSONResponse(payload, status_code=code)


@router.post("/api/docker/containers/{container_id}/{action}")
def post_docker_action(container_id: str, action: str):
    code, payload = container_action(container_id, action)
    return JSONResponse(payload, status_code=code)
