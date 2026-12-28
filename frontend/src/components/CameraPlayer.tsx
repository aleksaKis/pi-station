import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Expand,
  Maximize2,
  Minimize2,
  RefreshCw,
  Video,
  Volume2,
  VolumeX,
} from "lucide-react";

interface CameraPlayerProps {
  compact?: boolean;
  demo?: boolean | null;
}

type CamState = "connecting" | "live" | "offline";

export function CameraPlayer({ compact = false, demo = false }: CameraPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const sessionUrlRef = useRef<string | null>(null);
  const retryTimerRef = useRef<number | null>(null);

  const [state, setState] = useState<CamState>(demo ? "offline" : "connecting");
  const [statusMsg, setStatusMsg] = useState<string>(
    demo ? "Preview standby — connect MediaMTX on your Raspberry Pi" : "Connecting WebRTC stream…"
  );
  const [muted, setMuted] = useState(true);
  const [hasAudio, setHasAudio] = useState(false);
  const [cover, setCover] = useState(true);
  const [resolution, setResolution] = useState<string>("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  const teardown = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (sessionUrlRef.current) {
      const url = sessionUrlRef.current;
      sessionUrlRef.current = null;
      fetch(url, { method: "DELETE", keepalive: true }).catch(() => {});
    }
  }, []);

  const connect = useCallback(
    async (manual = false) => {
      teardown();
      if (demo && !manual) {
        setState("offline");
        setStatusMsg("Preview standby — connect MediaMTX on your Raspberry Pi");
        return;
      }
      setState("connecting");
      setStatusMsg("Connecting WebRTC stream…");
      setHasAudio(false);

      const pc = new RTCPeerConnection({ iceServers: [] });
      pcRef.current = pc;
      pc.addTransceiver("video", { direction: "recvonly" });
      pc.addTransceiver("audio", { direction: "recvonly" });

      const stream = new MediaStream();
      pc.ontrack = (ev) => {
        stream.addTrack(ev.track);
        if (ev.track.kind === "audio") setHasAudio(true);
        if (videoRef.current && videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        if (pcRef.current !== pc) return;
        if (pc.connectionState === "connected") {
          setState("live");
          setStatusMsg("Live");
        } else if (
          pc.connectionState === "failed" ||
          pc.connectionState === "disconnected" ||
          pc.connectionState === "closed"
        ) {
          setState("offline");
          setStatusMsg("Stream disconnected — retrying");
          retryTimerRef.current = window.setTimeout(() => connect(false), 5000);
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await new Promise<void>((resolve) => {
          if (pc.iceGatheringState === "complete") return resolve();
          const timer = window.setTimeout(resolve, 1200);
          pc.onicegatheringstatechange = () => {
            if (pc.iceGatheringState === "complete") {
              window.clearTimeout(timer);
              resolve();
            }
          };
        });

        const resp = await fetch("/api/whep", {
          method: "POST",
          headers: { "Content-Type": "application/sdp" },
          body: pc.localDescription?.sdp || offer.sdp,
          cache: "no-store",
        });

        if (!resp.ok) throw new Error(`MediaMTX HTTP ${resp.status}`);
        const loc = resp.headers.get("Location");
        if (loc && loc.startsWith("/api/whep/")) sessionUrlRef.current = loc;
        const answerSdp = await resp.text();
        await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
      } catch (err) {
        if (pcRef.current !== pc) return;
        setState("offline");
        setStatusMsg(err instanceof Error ? err.message : "Camera unavailable");
        if (!demo) {
          retryTimerRef.current = window.setTimeout(() => connect(false), 8000);
        }
      }
    },
    [demo, teardown]
  );

  useEffect(() => {
    if (demo === null || demo === undefined) return;
    connect(false);
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      teardown();
    };
  }, [connect, demo, teardown]);

  const handleSnapshot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const link = document.createElement("a");
    link.download = `pi-station-snap-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen().catch(() => {});
    } else {
      await document.exitFullscreen().catch(() => {});
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative rounded-md bg-[#070709] border border-[var(--border-subtle)] overflow-hidden group ${
        compact ? "aspect-video" : "aspect-video max-h-[72vh] w-full"
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v.videoWidth) setResolution(`${v.videoWidth}×${v.videoHeight}`);
        }}
        className={`w-full h-full ${cover ? "object-cover" : "object-contain"} ${
          state === "live" ? "opacity-100" : "opacity-0"
        } transition-opacity duration-300`}
      />

      {state !== "live" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#09090b]">
          <div className="w-10 h-10 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center mb-3">
            <Video className="w-4 h-4 text-[var(--text-secondary)]" />
          </div>
          <div className="text-sm font-semibold text-[var(--text-primary)] mb-1">
            {state === "connecting" ? "Connecting to Camera…" : "Camera Standby"}
          </div>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mb-4">
            {statusMsg}
          </p>
          <button
            onClick={() => connect(true)}
            className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reconnect Stream
          </button>
        </div>
      )}

      {/* Top Status Tag */}
      <div className="absolute top-3 left-3 flex items-center gap-2 rounded-md bg-black/70 border border-white/10 px-2.5 py-1 backdrop-blur-sm">
        <span
          className={`status-dot ${
            state === "live"
              ? "dot-emerald animate-live"
              : state === "connecting"
              ? "dot-amber animate-live"
              : "dot-muted"
          }`}
        />
        <span className="text-xs font-medium text-white">
          {state === "live" ? "Live" : state === "connecting" ? "Connecting" : "Standby"}
        </span>
        {resolution && (
          <span className="font-mono-num text-[11px] text-white/60 pl-1.5 border-l border-white/15">
            {resolution}
          </span>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-md bg-black/70 border border-white/10 p-1 backdrop-blur-sm">
        {hasAudio && (
          <button
            onClick={() => setMuted((m) => !m)}
            title={muted ? "Unmute" : "Mute"}
            className="p-1.5 rounded-lg hover:bg-white/10 text-white/90 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        )}
        <button
          onClick={() => setCover((c) => !c)}
          title={cover ? "Fit frame" : "Fill frame"}
          className="p-1.5 rounded-lg hover:bg-white/10 text-white/90 transition-colors cursor-pointer"
        >
          <Expand className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={handleSnapshot}
          disabled={state !== "live"}
          title="Capture snapshot"
          className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-35 text-white/90 transition-colors cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => connect(true)}
          title="Reconnect"
          className="p-1.5 rounded-lg hover:bg-white/10 text-white/90 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={toggleFullscreen}
          title="Fullscreen"
          className="p-1.5 rounded-lg hover:bg-white/10 text-white/90 transition-colors cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
