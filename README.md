<div align="center">

# ⚡ pi-station

**Precision Telemetry, Environmental Monitoring, NVR Camera & Home Server Command Deck for Raspberry Pi**

[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Raspberry Pi](https://img.shields.io/badge/Raspberry_Pi-4%20%7C%205%20%7C%20Zero%202W-C51A4A?style=flat-square&logo=raspberrypi&logoColor=white)](https://www.raspberrypi.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-c8ff2e?style=flat-square)](LICENSE)

*Turn any Raspberry Pi into a pitch-black, real-time instrument deck for hardware diagnostics, indoor air quality, live WebRTC video, Docker/systemd operations, and homelab utilities.*

</div>

---

## ✨ Features

### 🖥️ Deep Raspberry Pi Hardware Monitoring
- **Real-Time WebSocket Streaming (`/ws/telemetry`)** — Sub-second live updates with rolling sparkline history (no heavy Prometheus/Grafana stack required).
- **VideoCore Firmware Diagnostics (`vcgencmd`)** — Core voltage, ARM/GPU clocks, fan RPM, and full 32-bit **throttle bitmask decoding** (instant alerts for under-voltage, frequency capping, thermal throttling, and soft temperature limits).
- **Per-Core CPU, Memory, Swap & Storage** — Individual core bars, CPU governor & MHz scaling, RAM/cache/swap breakdown, multi-mount storage meters (SD, NVMe, USB), live disk read/write I/O, and live **Top Processes** inspector.
- **Network & Wireless** — Live RX/TX throughput per interface (`eth0`, `wlan0`, `tailscale0`, `wg0`), IP addresses, link speed, and Wi-Fi SSID/RSSI strength.

### 🌡️ BME680 Atmospheric & Air Quality Station
- **Live Environmental Metrics** — Temperature, relative humidity, barometric pressure, and VOC gas resistance logged via I2C (`logger.py`).
- **Computed Comfort & Weather Telemetry** — Automatic **Dew Point**, **Feels Like / Heat Index**, **IAQ Score (0–100)**, and **Barometric Pressure Trend**.
- **Interactive Multi-Series Charts** — Crosshair hover inspection, `1H` / `6H` / `24H` / `7D` / custom range selector, Auto vs. Fixed scales, one-click **CSV Export**, and I2C hardware diagnostics with remote logger restart.

### 📹 Live Camera & NVR Recordings
- **Zero-Latency WebRTC (MediaMTX WHEP)** — Live browser camera view with fullscreen, fit/fill toggle, audio controls, PNG snapshot capture, and automatic reconnect.
- **24-Hour NVR Timeline Archive** — Scrubbable 24h footage timeline, day picker, quick-jump buttons (`-5m`, `-15m`, `-60m`), HTTP 206 byte-range MP4 seeking (Safari/iOS/Chrome/Firefox compatible), and direct clip downloads.

### 🛠️ Home Server Command Hub
- **Systemd Service Manager** — Monitor tracked home server units, view PID/memory/restarts, start/restart services, and inspect live `journalctl` logs in-browser.
- **Docker Container Monitor** — Live CPU/RAM usage, state badges, start/stop/restart actions, and streaming container log viewer.
- **Homelab Launchpad Bookmarks** — Customizable service grid (Pi-hole, Home Assistant, Jellyfin, Portainer, Syncthing, Tailscale, etc.) with live HTTP reachability & latency indicators.
- **Wake-on-LAN & Network Probe** — Wake sleeping NAS/workstations on your LAN with magic packets and run quick ICMP ping diagnostics.
- **Threshold Alerts & Safe Power Controls** — Configurable temperature, disk, CPU, memory, and VOC alerts, plus opt-in host reboot/shutdown behind explicit confirmation.

### 🎨 Minimal Architectural Dark Design
- True neutral charcoal surfaces (`#09090b` / `#111113`), crisp `6–8px` card geometry, monochrome high-contrast controls, restrained semantic telemetry colors, `Inter` + tabular `JetBrains Mono` typography, and a one-click **Light Mode** toggle.

---

## 🏗️ Architecture

```text
pi-station/
├── backend/
│   ├── app.py                 # FastAPI app, WebSocket stream, SPA static host
│   ├── config.py              # Env settings + persistent data/config.json
│   ├── demo.py                # Realistic live RPi 5 simulator (auto-enabled on macOS/dev)
│   ├── collectors/            # System/vcgencmd, BME680 CSV cache, systemd, Docker, MediaMTX, WoL
│   └── routers/               # REST & WebSocket APIs (/docs for interactive OpenAPI)
├── frontend/                  # React 19 + TypeScript + Vite 6 + Tailwind CSS v4 SPA
├── logger.py                  # Standalone BME680 I2C CSV + status daemon
├── server.py                  # Uvicorn entrypoint
├── install.sh                 # One-step Raspberry Pi systemd installer
├── Dockerfile                 # Multi-stage container build
└── docker-compose.yml         # Ready-to-run homelab compose stack
```

---

## 🚀 Quick Start

### 1. Raspberry Pi (Native systemd Install)

```sh
sudo apt update
sudo apt install -y python3-venv python3-pip i2c-tools nodejs npm
sudo raspi-config nonint do_i2c 0
sudo usermod -aG i2c,video "$USER"

git clone https://github.com/aleksaKis/station.git pi-station
cd pi-station
./install.sh
```

Open **`http://<your-pi-ip>:8090`** in your browser!

Check services:
```sh
systemctl status pi-station.service bme680-logger.service
journalctl -u pi-station.service -f
```

### 2. Docker Compose

```sh
docker compose up -d --build
```

### 3. Local Development / Instant Demo Mode (macOS / Linux)

When launched on macOS (or with `DEMO_MODE=1`), **pi-station** automatically runs a live Raspberry Pi 5 + BME680 + Docker + systemd simulator so you can develop and preview every view without hardware attached:

```sh
# Terminal 1 — FastAPI backend (port 8090)
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./venv/bin/python server.py

# Terminal 2 — Vite React frontend with hot reload (port 5173)
cd frontend
npm install
npm run dev
```

Visit **`http://localhost:5173`** (or build the production bundle with `npm run build` and visit **`http://localhost:8090`**). Interactive API docs are available at **`/docs`**.

---

## 📷 Optional Camera Setup (MediaMTX)

`pi-station` expects MediaMTX to publish a path named `cam` with WHEP at `http://127.0.0.1:8889/cam/whep`:

1. Install [MediaMTX](https://github.com/bluenviron/mediamtx) and copy `systemd/mediamtx.service` to `/etc/systemd/system/`.
2. Merge `mediamtx/cam.yml` into `/etc/mediamtx.yml`.
3. Enable the service: `sudo systemctl enable --now mediamtx.service`.

---

## ⚙️ Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `DASH_HOST` | `0.0.0.0` | Server bind address |
| `DASH_PORT` | `8090` | HTTP / WebSocket port |
| `DEMO_MODE` | *auto* | `1` to force simulated RPi telemetry; `0` to force live Linux collectors |
| `HOST_SAMPLE_INTERVAL` | `1.5` | Telemetry sample & WebSocket push interval (seconds) |
| `BME_CSV` | `data/readings.csv` | BME680 CSV history path |
| `BME_INTERVAL` | `60` | BME680 sample interval in seconds (`logger.py`) |
| `WHEP_URL` | `http://127.0.0.1:8889/cam/whep` | Upstream MediaMTX WHEP endpoint |
| `PLAYBACK_URL` | `http://127.0.0.1:9996` | MediaMTX playback server URL |
| `RECORDINGS_DIR` | `/var/lib/mediamtx/recordings/cam` | Directory of recorded `.mp4` segments |
| `ENABLE_SERVICE_ACTIONS` | `1` | Allow start/stop/restart for allowlisted systemd units & Docker containers |
| `ENABLE_POWER_ACTIONS` | `0` | Set to `1` to enable confirmed host Reboot / Shutdown |

---

## 📄 License

MIT — see [LICENSE](LICENSE).
