#!/bin/sh
# Install Pi Station (FastAPI + React SPA + BME680 I2C logger) on Raspberry Pi.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
USER_NAME=$(id -un)

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 is required" >&2
  exit 1
fi

echo "==> Setting up Python virtual environment..."
python3 -m venv "$ROOT/venv"
"$ROOT/venv/bin/pip" install --upgrade pip >/dev/null
"$ROOT/venv/bin/pip" install -r "$ROOT/requirements.txt"

if [ -e /dev/i2c-1 ] || [ "$(uname -s)" = "Linux" ]; then
  echo "==> Installing Raspberry Pi I2C sensor dependencies..."
  "$ROOT/venv/bin/pip" install -r "$ROOT/requirements-pi.txt" || \
    echo "Note: BME680 Python packages skipped (install manually if using BME680)."
fi

if [ ! -f "$ROOT/frontend/dist/index.html" ] || [ "${1:-}" = "--build" ]; then
  if command -v npm >/dev/null 2>&1; then
    echo "==> Building Pi Station web frontend..."
    (cd "$ROOT/frontend" && npm ci --no-audit --no-fund && npm run build)
  else
    echo "Warning: npm not found and frontend/dist is missing." >&2
    echo "Install Node.js 20+ (or build frontend/dist on another machine) before starting." >&2
  fi
fi

mkdir -p "$ROOT/data"

install_unit() {
  name=$1
  sed \
    -e "s|@INSTALL_DIR@|$ROOT|g" \
    -e "s|@USER@|$USER_NAME|g" \
    "$ROOT/systemd/$name.in" | sudo tee "/etc/systemd/system/$name" >/dev/null
}

install_unit bme680-logger.service
install_unit pi-station.service

sudo systemctl daemon-reload
sudo systemctl enable bme680-logger.service pi-station.service
sudo systemctl restart bme680-logger.service pi-station.service

echo ""
echo "Pi Station is live on http://$(hostname -I 2>/dev/null | awk '{print $1}'):8090"
if ! id -nG "$USER_NAME" | tr " " "\n" | grep -qx i2c; then
  echo "Tip: Add user to i2c/video groups: sudo usermod -aG i2c,video $USER_NAME"
fi
if [ ! -e /dev/i2c-1 ]; then
  echo "Tip: Enable I2C for BME680: sudo raspi-config nonint do_i2c 0"
fi
if [ ! -x /usr/local/bin/mediamtx ]; then
  echo "Tip: MediaMTX not installed — camera & NVR tabs stay on standby until mediamtx/cam.yml is configured."
fi
