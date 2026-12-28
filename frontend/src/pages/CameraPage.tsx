import { Link } from "react-router-dom";
import { Film, Radio, Sliders, Video } from "lucide-react";
import type { LiveTelemetryState } from "../lib/useTelemetry";
import { CameraPlayer } from "../components/CameraPlayer";

export function CameraPage({ telemetry }: { telemetry: LiveTelemetryState }) {
  const { host } = telemetry;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Live Camera
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Low-latency WebRTC video feed proxied from MediaMTX.
          </p>
        </div>
        <Link
          to="/recordings"
          className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs"
        >
          <Film className="w-3.5 h-3.5" />
          Open Recordings
        </Link>
      </div>

      <div className="card p-3">
        <CameraPlayer demo={host ? Boolean(host.demo) : null} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-4">
          <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Radio className="w-4 h-4 text-[var(--text-muted)]" />
            WebRTC / WHEP
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Signaling proxied via <code className="font-mono-num">/api/whep</code> to local MediaMTX.
          </p>
        </div>
        <div className="card p-4">
          <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Video className="w-4 h-4 text-[var(--text-muted)]" />
            Hardware Pipeline
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            libcamera · rpiCamera H.264 stream at 1280×720.
          </p>
        </div>
        <div className="card p-4">
          <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--text-muted)]" />
            Quick Controls
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            PNG snapshot capture, fit/fill toggle, fullscreen, and auto-reconnect.
          </p>
        </div>
      </div>
    </div>
  );
}
