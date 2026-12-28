# pi-station

A self-hosted web dashboard for Raspberry Pi home servers. It monitors Pi hardware, logs a BME680 environmental sensor, proxies a MediaMTX camera feed and recordings, and gives you quick control over systemd services, Docker containers, and local homelab tools.

Built with FastAPI + WebSockets on the backend and React + TypeScript + Tailwind on the frontend. No database, Prometheus, or Grafana required — telemetry streams over WebSocket and sensor history stays in a plain CSV file.

## What it does

- **Raspberry Pi telemetry**: CPU load, per-core usage, clock speed, governor, RAM/swap, mounted disks, disk I/O, network rates, Wi-Fi signal, top processes, and `vcgencmd` diagnostics (core voltage, ARM/GPU clocks, fan RPM, and decoded under-voltage/throttling flags).
- **BME680 environment station**: `logger.py` polls a BME680 over I2C (`0x76` or `0x77`) and appends `data/readings.csv`. The UI plots temperature, humidity, pressure, and gas resistance with derived dew point, feels-like temperature, IAQ estimate, range presets, min/avg/max stats, and CSV export.
- **Camera and recordings**: Proxies a MediaMTX WHEP WebRTC stream for live viewing (fullscreen, snapshot, auto-reconnect) and serves recorded `.mp4` segments with a 24-hour timeline scrubber and HTTP 206 byte-range seeking.
- **Services and Docker**: Check status, inspect `journalctl` / `docker logs`, and start, stop, or restart tracked systemd units and Docker containers.
- **Home server hub**: Configurable service bookmarks with live HTTP reachability checks, Wake-on-LAN magic packets, ICMP ping probe, configurable alert thresholds, and opt-in host reboot/shutdown.

## Install on Raspberry Pi

Tested on Raspberry Pi OS (Debian Bookworm / Trixie, 64-bit).

```sh
sudo apt update
sudo apt install -y python3-venv python3-pip i2c-tools nodejs npm
sudo raspi-config nonint do_i2c 0
sudo usermod -aG i2c,video "$USER"

git clone https://github.com/aleksaKis/pi-station.git
cd pi-station
./install.sh
```

Log out and back in if you were just added to `i2c` or `video`. Then open `http://<pi-ip>:8090`.

`install.sh` creates `venv/`, installs Python dependencies, builds `frontend/dist`, and installs two systemd units:

- `pi-station.service` (aliased as `station.service`) — runs `server.py`
- `bme680-logger.service` — runs `logger.py`

```sh
systemctl status pi-station.service bme680-logger.service
journalctl -u pi-station.service -f
```

## Docker

```sh
docker compose up -d --build
```

Edit `docker-compose.yml` to adjust volume mounts (Docker socket, MediaMTX recordings directory, and `./data`).

## Local development

On macOS or any machine without `/proc/stat`, `pi-station` automatically starts in simulated demo mode (`DEMO_MODE=1`) so you can work on the UI without Pi hardware attached.

```sh
# Backend on :8090
python3 -m venv venv
./venv/bin/pip install -r requirements.txt
./venv/bin/python server.py

# Frontend dev server on :5173 (proxies /api and /ws to :8090)
cd frontend
npm install
npm run dev
```

Build the production frontend bundle with `cd frontend && npm run build`. FastAPI serves `frontend/dist` directly on `:8090`, and interactive API docs are available at `/docs`.

## Camera setup (optional)

`pi-station` works without a camera. To enable live video and recordings, install [MediaMTX](https://github.com/bluenviron/mediamtx) publishing a path named `cam` with WHEP at `http://127.0.0.1:8889/cam/whep`:

1. Copy `systemd/mediamtx.service` to `/etc/systemd/system/` if you don't already have a unit.
2. Merge `mediamtx/cam.yml` into `/etc/mediamtx.yml` (set `rpiCameraHFlip: true` and `rpiCameraVFlip: true` if mounted upside down).
3. Run `sudo systemctl enable --now mediamtx.service`.

## Configuration

User-editable settings (station name, bookmarks, Wake-on-LAN hosts, tracked systemd units, alert thresholds) are stored in `data/config.json`. Runtime environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `DASH_HOST` | `0.0.0.0` | Server bind address |
| `DASH_PORT` | `8090` | HTTP and WebSocket port |
| `DEMO_MODE` | auto | `1` for simulated telemetry, `0` to force live host collectors |
| `HOST_SAMPLE_INTERVAL` | `1.5` | Telemetry sample interval in seconds |
| `BME_CSV` | `data/readings.csv` | BME680 CSV log path |
| `BME_INTERVAL` | `60` | Seconds between sensor rows in `logger.py` |
| `WHEP_URL` | `http://127.0.0.1:8889/cam/whep` | Upstream MediaMTX WHEP URL |
| `PLAYBACK_URL` | `http://127.0.0.1:9996` | MediaMTX playback server URL |
| `RECORDINGS_DIR` | `/var/lib/mediamtx/recordings/cam` | Directory containing recorded `.mp4` files |
| `ENABLE_SERVICE_ACTIONS` | `1` | Set to `0` to make systemd and Docker views read-only |
| `ENABLE_POWER_ACTIONS` | `0` | Set to `1` to enable confirmed host reboot/shutdown |

CSV columns are `timestamp,temperature_c,humidity_pct,pressure_hpa,gas_ohms`. Local data files (`data/*.csv`, `data/*.json`) are gitignored.

## License

MIT. See [LICENSE](LICENSE).
