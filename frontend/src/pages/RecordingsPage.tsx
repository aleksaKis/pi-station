import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock, Download, Film, HardDrive, Play, RefreshCw } from "lucide-react";
import type { RecordingSegment, RecordingsPayload } from "../types/api";
import { apiGet } from "../lib/api";
import { fmtBytes, fmtDateTime, fmtDuration } from "../lib/format";
import { SegmentedBar } from "../components/SegmentedBar";

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function RecordingsPage() {
  const [data, setData] = useState<RecordingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState<string>("");
  const [activeSrc, setActiveSrc] = useState<string | null>(null);
  const [activeLabel, setActiveLabel] = useState<string>("Select a timeline span or clip");
  const [activeSegment, setActiveSegment] = useState<string | null>(null);
  const [hoverTime, setHoverTime] = useState<{ xPct: number; label: string } | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const loadRecordings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<RecordingsPayload>("/api/recordings");
      setData(res);
      const latestIso = res.storage.newest || res.now;
      if (latestIso && !selectedDay) {
        setSelectedDay(dayKey(Date.parse(latestIso)));
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [selectedDay]);

  useEffect(() => {
    loadRecordings();
  }, [loadRecordings]);

  const availableDays = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    data.spans.forEach((s) => {
      set.add(dayKey(Date.parse(s.start)));
      set.add(dayKey(Date.parse(s.end)));
    });
    data.segments.forEach((s) => set.add(dayKey(Date.parse(s.start))));
    if (!set.size) set.add(dayKey(Date.now()));
    return Array.from(set).sort().reverse();
  }, [data]);

  const dayBounds = useMemo(() => {
    if (!selectedDay) {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      return { start: now.getTime(), end: now.getTime() + 86400_000 };
    }
    const [y, m, d] = selectedDay.split("-").map(Number);
    const start = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    return { start, end: start + 86400_000 };
  }, [selectedDay]);

  const daySpans = useMemo(() => {
    if (!data) return [];
    const { start, end } = dayBounds;
    return data.spans
      .map((s) => {
        const sMs = Math.max(start, Date.parse(s.start));
        const eMs = Math.min(end, Date.parse(s.end));
        if (eMs <= sMs) return null;
        return {
          leftPct: ((sMs - start) / 86400_000) * 100,
          widthPct: Math.max(0.4, ((eMs - sMs) / 86400_000) * 100),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [data, dayBounds]);

  const daySegments = useMemo(() => {
    if (!data) return [];
    if (!selectedDay) return data.segments;
    return data.segments.filter((seg) => dayKey(Date.parse(seg.start)) === selectedDay);
  }, [data, selectedDay]);

  const playClip = (startMs: number, durationS: number, label: string, segName: string | null = null) => {
    setActiveLabel(label);
    setActiveSegment(segName);
    if (data?.demo) {
      setActiveSrc(null);
      return;
    }
    if (data?.playback_available) {
      const qs = new URLSearchParams({
        start: new Date(startMs).toISOString(),
        duration: String(Math.max(10, Math.round(durationS))),
        format: "mp4",
      });
      setActiveSrc(`/api/recordings/playback?${qs.toString()}`);
    } else if (segName) {
      setActiveSrc(`/api/recordings/file/${encodeURIComponent(segName)}`);
    }
  };

  const playSegment = (seg: RecordingSegment) => {
    playClip(
      Date.parse(seg.start),
      seg.duration_s || 600,
      `${fmtDateTime(seg.start)} (${fmtDuration(seg.duration_s)})`,
      seg.name
    );
  };

  const jumpRecent = (minutes: number) => {
    if (!data) return;
    const endMs = data.storage.newest ? Date.parse(data.storage.newest) : Date.now();
    const startMs = endMs - minutes * 60 * 1000;
    playClip(startMs, minutes * 60, `Last ${minutes} min ending ${fmtDateTime(endMs)}`);
  };

  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!timelineRef.current) return;
    const rect = timelineRef.current.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetMs = dayBounds.start + frac * 86400_000;
    playClip(targetMs, 300, `5m clip @ ${fmtDateTime(targetMs)}`);
  };

  const handleTimelineMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!timelineRef.current) return;
    const rect = timelineRef.current.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetMs = dayBounds.start + frac * 86400_000;
    setHoverTime({
      xPct: frac * 100,
      label: new Date(targetMs).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Recordings
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            24-hour NVR timeline scrubber and downloadable MP4 clips.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {[5, 15, 60].map((m) => (
            <button
              key={m}
              onClick={() => jumpRecent(m)}
              className="btn-secondary px-3 py-1.5 text-xs font-mono-num"
            >
              -{m}m
            </button>
          ))}
          <button
            onClick={loadRecordings}
            className="btn-secondary p-2"
            title="Refresh recordings"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4">
          <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Recorded Footage
          </div>
          <div className="font-mono-num text-2xl font-semibold text-[var(--accent-indigo)]">
            {fmtDuration(data?.storage.total_duration_s)}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            {data?.storage.segment_count ?? 0} MP4 clips
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Archive Size
          </div>
          <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)]">
            {fmtBytes(data?.storage.recordings_bytes)}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1">
            Retention: {data?.config.retention || "mediamtx default"}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5 mb-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[var(--accent-amber)]" />
            Volume Usage
          </div>
          <div className="font-mono-num text-2xl font-semibold text-[var(--text-primary)] mb-2">
            {data?.storage.disk ? `${data.storage.disk.used_pct.toFixed(1)}%` : "—"}
          </div>
          <SegmentedBar pct={data?.storage.disk?.used_pct ?? 0} height={6} />
        </div>
        <div className="card p-4">
          <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Playback Engine
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2 mt-1">
            <span className={`status-dot ${data?.playback_available ? "dot-emerald" : "dot-amber"}`} />
            {data?.playback_available ? "HTTP 206 Seeking" : "Clip / Preview"}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1.5 truncate">
            {data?.playback_error || `Path: ${data?.config.path || "cam"}`}
          </div>
        </div>
      </div>

      {/* Player + 24h Timeline */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Film className="w-4 h-4 text-[var(--accent-indigo)]" />
            <span>{activeLabel}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {availableDays.slice(0, 7).map((d) => (
              <button
                key={d}
                onClick={() => setSelectedDay(d)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono-num transition-colors cursor-pointer ${
                  selectedDay === d
                    ? "bg-[var(--text-primary)] text-[var(--bg-canvas)] font-medium"
                    : "bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className="aspect-video max-h-[58vh] w-full rounded-xl bg-[#0a0c12] border border-[var(--border-subtle)] flex items-center justify-center overflow-hidden">
          {activeSrc ? (
            <video
              key={activeSrc}
              src={activeSrc}
              controls
              autoPlay
              playsInline
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="text-center p-6">
              <div className="w-12 h-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] flex items-center justify-center mx-auto mb-3">
                <Play className="w-5 h-5 text-[var(--accent-indigo)]" />
              </div>
              <div className="text-sm font-medium text-[var(--text-primary)]">
                {data?.demo
                  ? "Preview Timeline Ready"
                  : "Choose a moment on the timeline or a clip below"}
              </div>
              {data?.demo && (
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Connect MediaMTX on your Raspberry Pi for live MP4 range playback.
                </p>
              )}
            </div>
          )}
        </div>

        {/* 24h Scrubber */}
        <div>
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-2">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              24-Hour Timeline ({selectedDay || "Today"})
            </span>
            <span className="font-mono-num">
              {hoverTime ? `Seek ${hoverTime.label}` : "Click anywhere to play 5 min clip"}
            </span>
          </div>
          <div
            ref={timelineRef}
            onClick={handleTimelineClick}
            onMouseMove={handleTimelineMove}
            onMouseLeave={() => setHoverTime(null)}
            className="relative h-12 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-crosshair overflow-hidden"
          >
            {Array.from({ length: 24 }).map((_, h) => (
              <div
                key={h}
                className="absolute top-0 bottom-0 border-l border-[var(--border-subtle)]"
                style={{ left: `${(h / 24) * 100}%` }}
              >
                {h % 3 === 0 && (
                  <span className="absolute bottom-1 left-1.5 font-mono-num text-[10px] text-[var(--text-muted)]">
                    {String(h).padStart(2, "0")}
                  </span>
                )}
              </div>
            ))}

            {daySpans.map((sp, i) => (
              <div
                key={i}
                className="absolute top-2 h-4 rounded-xs bg-[var(--accent-blue)]/80"
                style={{ left: `${sp.leftPct}%`, width: `${sp.widthPct}%` }}
              />
            ))}

            {hoverTime && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--accent-amber)] pointer-events-none"
                style={{ left: `${hoverTime.xPct}%` }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Clips List */}
      <div className="card p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold">Recorded Clips ({daySegments.length})</h2>
          <p className="text-xs text-[var(--text-secondary)]">Click a clip to play or download</p>
        </div>
        <div className="space-y-2">
          {daySegments.length === 0 ? (
            <div className="text-sm text-[var(--text-muted)] py-8 text-center">
              No recording clips found for {selectedDay}.
            </div>
          ) : (
            daySegments.map((seg) => (
              <div
                key={seg.name}
                onClick={() => playSegment(seg)}
                className={`rounded-md px-3.5 py-2.5 border flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors ${
                  activeSegment === seg.name
                    ? "border-[var(--border-strong)] bg-[var(--bg-card-hover)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="flex items-center gap-3 text-xs">
                  <Play className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                  <div>
                    <div className="font-medium text-[var(--text-primary)] flex items-center gap-2">
                      {fmtDateTime(seg.start)}
                      {seg.is_active && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 text-[var(--accent-rose)]">
                          Recording
                        </span>
                      )}
                    </div>
                    <div className="font-mono-num text-[11px] text-[var(--text-muted)]">
                      {seg.name}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-4 font-mono-num text-xs text-[var(--text-secondary)]">
                  <span>{fmtDuration(seg.duration_s)}</span>
                  <span>{fmtBytes(seg.size_bytes)}</span>
                  {!data?.demo && (
                    <a
                      href={`/api/recordings/file/${encodeURIComponent(seg.name)}?download=1`}
                      onClick={(e) => e.stopPropagation()}
                      className="btn-secondary p-1.5"
                      title="Download MP4"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
