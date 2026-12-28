# Multi-stage Dockerfile for Pi Station (React SPA + FastAPI Backend)
FROM node:22-alpine AS ui-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim AS runtime
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DASH_HOST=0.0.0.0 \
    DASH_PORT=8090

RUN apt-get update && apt-get install -y --no-install-recommends iputils-ping iproute2 procps \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./backend/
COPY server.py logger.py ./
COPY --from=ui-builder /app/frontend/dist ./frontend/dist

RUN mkdir -p /app/data
EXPOSE 8090

CMD ["python", "server.py"]
