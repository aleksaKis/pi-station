export interface DiskMount {
  mount: string;
  device: string;
  fstype: string;
  total: number;
  used: number;
  free: number;
  pct: number;
}

export interface NetIfaceStats {
  rx_bps: number;
  tx_bps: number;
  rx_total?: number;
  tx_total?: number;
  ip?: string | null;
  state?: string;
  speed_mbps?: number | null;
}

export interface WifiInfo {
  interface: string;
  ssid: string | null;
  signal_dbm: number;
  quality_pct: number;
}

export interface RpiDiagnostics {
  available: boolean;
  core_volts: number | null;
  arm_clock_mhz: number | null;
  gpu_clock_mhz: number | null;
  arm_mem_mb: number | null;
  gpu_mem_mb: number | null;
  throttled_hex: string | null;
  under_voltage_now: boolean;
  freq_capped_now: boolean;
  throttled_now: boolean;
  soft_temp_limit_now: boolean;
  under_voltage_occurred: boolean;
  freq_capped_occurred: boolean;
  throttled_occurred: boolean;
  soft_temp_limit_occurred: boolean;
  fan_rpm: number | null;
}

export interface HostSnapshot {
  hostname: string;
  model: string;
  os?: string;
  kernel?: string;
  arch?: string;
  cores: number;
  uptime_s: number;
  load: [number, number, number];
  cpu_pct: number | null;
  cpu_mhz: number | null;
  cpu_min_mhz?: number | null;
  cpu_max_mhz?: number | null;
  cpu_governor?: string | null;
  cores_pct: (number | null)[];
  mem_total: number;
  mem_used: number;
  mem_cached?: number;
  mem_pct: number;
  swap_total?: number;
  swap_used?: number;
  swap_pct?: number;
  disk_total: number;
  disk_used: number;
  disk_pct: number;
  mounts: DiskMount[];
  disk_io?: {
    read_bps: number;
    write_bps: number;
  };
  temp_c: number | null;
  rpi: RpiDiagnostics;
  net: Record<string, NetIfaceStats>;
  wifi?: WifiInfo | null;
  demo?: boolean;
  time: string;
}

export interface TelemetryHistoryPoint {
  t: string;
  cpu_pct: number;
  temp_c: number | null;
  mem_pct: number;
  rx_bps: number;
  tx_bps: number;
  disk_read_bps: number;
  disk_write_bps: number;
}

export interface SensorReading {
  t: string;
  temperature_c: number | null;
  humidity_pct: number | null;
  pressure_hpa: number | null;
  gas_ohms: number | null;
}

export interface DerivedMetrics {
  dew_point_c: number | null;
  feels_like_c: number | null;
  iaq_score: number | null;
  iaq_label: string | null;
  pressure_trend: "rising" | "falling" | "steady" | null;
}

export interface SensorStatus {
  model: string;
  state: string;
  detected: boolean | null;
  i2c_bus: number;
  i2c_bus_present: boolean;
  i2c_addr: string | null;
  chip_id: string | null;
  heat_stable: boolean;
  consecutive_errors: number;
  error: string | null;
  interval_s: number;
  last_sample_at: string | null;
  sample_age_s: number | null;
  updated_at: string | null;
  summary: string;
  service: {
    unit: string;
    active: string;
    sub: string;
    pid: number | null;
    restarts: number;
    since: string | null;
  };
}

export interface EnvironmentState {
  latest: SensorReading | null;
  previous: SensorReading | null;
  derived: DerivedMetrics;
  sensor: SensorStatus;
}

export interface AlertItem {
  id: string;
  severity: "warning" | "critical";
  category: string;
  title: string;
  message: string;
}

export interface ProcessItem {
  pid: number;
  user: string;
  name: string;
  cpu_pct: number;
  mem_pct: number;
  rss_bytes: number;
  command: string;
}

export interface ServiceItem {
  unit: string;
  description: string;
  active: string;
  sub: string;
  pid: number | null;
  memory_bytes: number;
  restarts: number;
  since: string | null;
  available: boolean;
}

export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  ports: string;
  cpu_pct: number;
  mem_usage: string;
  mem_pct: number;
}

export interface BookmarkItem {
  id: string;
  name: string;
  url: string;
  category: string;
  icon: string;
  description: string;
}

export interface BookmarkStatus {
  online: boolean;
  status: number | null;
  latency_ms: number | null;
  error?: string;
}

export interface WolDevice {
  id: string;
  name: string;
  mac: string;
  ip: string;
  broadcast: string;
  port: number;
}

export interface ThresholdsConfig {
  cpu_temp_warn_c: number;
  cpu_temp_crit_c: number;
  cpu_pct_warn: number;
  mem_pct_warn: number;
  disk_pct_warn: number;
  gas_ohms_warn: number;
}

export interface AppConfig {
  station_name: string;
  location: string;
  thresholds: ThresholdsConfig;
  tracked_services: string[];
  bookmarks: BookmarkItem[];
  wol_devices: WolDevice[];
}

export interface RecordingSpan {
  start: string;
  end: string;
  duration_s: number;
}

export interface RecordingSegment {
  name: string;
  start: string;
  end: string;
  mtime: string;
  size_bytes: number;
  duration_s: number | null;
  is_active: boolean;
}

export interface RecordingsPayload {
  now: string;
  playback_available: boolean;
  playback_error: string | null;
  config: {
    retention: string | null;
    segment_duration: string | null;
    path: string;
  };
  storage: {
    recordings_bytes: number;
    segment_count: number;
    total_duration_s: number;
    oldest: string | null;
    newest: string | null;
    disk: {
      total_bytes: number;
      used_bytes: number;
      free_bytes: number;
      used_pct: number;
    } | null;
  };
  spans: RecordingSpan[];
  segments: RecordingSegment[];
  demo?: boolean;
}

export interface AppInfo {
  name: string;
  station_name: string;
  location: string;
  version: string;
  demo: boolean;
  power_actions_enabled: boolean;
  service_actions_enabled: boolean;
}
