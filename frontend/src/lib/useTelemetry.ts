import { useEffect, useRef, useState } from "react";
import type {
  AlertItem,
  AppInfo,
  EnvironmentState,
  HostSnapshot,
  TelemetryHistoryPoint,
} from "../types/api";
import { apiGet } from "./api";

export interface LiveTelemetryState {
  host: HostSnapshot | null;
  history: TelemetryHistoryPoint[];
  environment: EnvironmentState | null;
  alerts: AlertItem[];
  info: AppInfo | null;
  connected: boolean;
  lastUpdate: number | null;
  error: string | null;
}

export function useTelemetry(): LiveTelemetryState {
  const [host, setHost] = useState<HostSnapshot | null>(null);
  const [history, setHistory] = useState<TelemetryHistoryPoint[]>([]);
  const [environment, setEnvironment] = useState<EnvironmentState | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [connected, setConnected] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const retryRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;

    // Seed immediately via HTTP so first paint is instant
    Promise.all([
      apiGet<AppInfo>("/api/info").catch(() => null),
      apiGet<HostSnapshot>("/api/host").catch(() => null),
      apiGet<{ history: TelemetryHistoryPoint[] }>("/api/telemetry/history").catch(() => null),
      apiGet<EnvironmentState>("/api/latest").catch(() => null),
      apiGet<{ alerts: AlertItem[] }>("/api/alerts").catch(() => null),
    ]).then(([appInfo, h, hist, env, al]) => {
      if (!active) return;
      if (appInfo) setInfo(appInfo);
      if (h) {
        setHost(h);
        setLastUpdate(Date.now());
      }
      if (hist?.history) setHistory(hist.history);
      if (env) setEnvironment(env);
      if (al?.alerts) setAlerts(al.alerts);
    });

    const connectWs = () => {
      if (!active) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/ws/telemetry`;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setConnected(false);
        return;
      }

      ws.onopen = () => {
        if (!active) return;
        setConnected(true);
        setError(null);
      };

      ws.onmessage = (ev) => {
        if (!active) return;
        try {
          const msg = JSON.parse(ev.data);
          if (msg.host) setHost(msg.host);
          if (Array.isArray(msg.history)) setHistory(msg.history);
          if (msg.environment) setEnvironment(msg.environment);
          if (Array.isArray(msg.alerts)) setAlerts(msg.alerts);
          setLastUpdate(Date.now());
        } catch {
          // ignore malformed frame
        }
      };

      ws.onerror = () => {
        if (!active) return;
        setError("Telemetry link interrupted");
      };

      ws.onclose = () => {
        if (!active) return;
        setConnected(false);
        retryRef.current = window.setTimeout(connectWs, 2000);
      };
    };

    connectWs();

    return () => {
      active = false;
      if (retryRef.current !== null) window.clearTimeout(retryRef.current);
      if (ws) ws.close();
    };
  }, []);

  return { host, history, environment, alerts, info, connected, lastUpdate, error };
}
