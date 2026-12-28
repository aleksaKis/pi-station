"""Pydantic request/response models for Pi Station API."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field


class ThresholdsModel(BaseModel):
    cpu_temp_warn_c: float = Field(70.0, ge=30, le=100)
    cpu_temp_crit_c: float = Field(80.0, ge=40, le=110)
    cpu_pct_warn: float = Field(85.0, ge=10, le=100)
    mem_pct_warn: float = Field(85.0, ge=10, le=100)
    disk_pct_warn: float = Field(85.0, ge=10, le=100)
    gas_ohms_warn: float = Field(50000.0, ge=1000, le=1000000)


class ConfigUpdateModel(BaseModel):
    station_name: Optional[str] = Field(None, min_length=1, max_length=64)
    location: Optional[str] = Field(None, max_length=100)
    thresholds: Optional[ThresholdsModel] = None
    tracked_services: Optional[list[str]] = None


class BookmarkCreateModel(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    url: str = Field(..., min_length=4, max_length=300)
    category: str = Field("General", max_length=32)
    icon: str = Field("globe", max_length=32)
    description: str = Field("", max_length=120)


class WolDeviceCreateModel(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    mac: str = Field(..., min_length=11, max_length=24)
    ip: str = Field("", max_length=64)
    broadcast: str = Field("255.255.255.255", max_length=64)
    port: int = Field(9, ge=1, le=65535)


class PingRequestModel(BaseModel):
    host: str = Field(..., min_length=1, max_length=128)


class PowerActionModel(BaseModel):
    action: Literal["reboot", "shutdown"]
    confirm: bool = False
