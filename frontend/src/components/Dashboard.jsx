import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format, formatDistanceToNowStrict } from 'date-fns';
import toast, { Toaster } from 'react-hot-toast';
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  BeakerIcon,
  BoltIcon,
  CloudIcon,
  CpuChipIcon,
  FireIcon,
  MoonIcon,
  SignalIcon,
  SparklesIcon,
  SunIcon,
} from '@heroicons/react/24/outline';
import { useDevices } from '../hooks/useDevices';
import { useTheme } from '../hooks/useTheme';
import {
  CLIENT_DEMO,
  controlPump,
  fetchHistory,
  fetchStatus,
  fetchTelemetry,
  getAiDecision,
  triggerAnalysis,
} from '../api/apiClient';
import { METRICS } from './metrics';

// Chart.js loads in its own chunk so the sensor cards can render first.
const HistoryChart = lazy(() => import('./HistoryChart'));

const TANK_CAPACITY_ML = 400;
const POLL_MS = 5000;
const RANGES = [
  { key: '1h', label: '1H', days: 1 / 24 },
  { key: '6h', label: '6H', days: 0.25 },
  { key: '24h', label: '24H', days: 1 },
];

const toMl = (pct) => Math.round((pct / 100) * TANK_CAPACITY_ML);
const cx = (...c) => c.filter(Boolean).join(' ');

function moistureStatus(v) {
  if (v < 30) return { label: 'Dry', tone: 'warn' };
  if (v > 70) return { label: 'Saturated', tone: 'info' };
  return { label: 'Optimal', tone: 'good' };
}
function tankStatus(v) {
  if (v < 20) return { label: 'Refill', tone: 'bad' };
  if (v < 40) return { label: 'Low', tone: 'warn' };
  return { label: 'OK', tone: 'good' };
}
function tempStatus(v) {
  if (v > 32) return { label: 'Hot', tone: 'warn' };
  if (v < 12) return { label: 'Cold', tone: 'info' };
  return { label: 'Comfortable', tone: 'good' };
}
function humidityStatus(v) {
  if (v < 35) return { label: 'Dry air', tone: 'warn' };
  if (v > 80) return { label: 'Humid', tone: 'info' };
  return { label: 'Normal', tone: 'good' };
}

const TONES = {
  good: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-300',
  warn: 'bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:text-amber-300',
  bad: 'bg-rose-500/10 text-rose-700 ring-rose-500/25 dark:text-rose-300',
  info: 'bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:text-sky-300',
  muted: 'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-300',
};

const Badge = ({ tone = 'muted', children, dot }) => (
  <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone])}>
    {dot && <span className={cx('h-1.5 w-1.5 rounded-full', dot)} />}
    {children}
  </span>
);

const Card = ({ className, children }) => (
  <div
    className={cx(
      'rounded-2xl border border-slate-200/80 bg-white/80 p-5 shadow-sm backdrop-blur',
      'dark:border-white/[0.06] dark:bg-slate-900/60 dark:shadow-none',
      className
    )}
  >
    {children}
  </div>
);

function Ring({ value, color }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-slate-200 dark:stroke-white/10" />
      <circle
        cx="32"
        cy="32"
        r={r}
        fill="none"
        strokeWidth="6"
        strokeLinecap="round"
        stroke={color}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(Math.max(value, 0), 100) / 100)}
        style={{ transition: 'stroke-dashoffset .6s ease' }}
      />
    </svg>
  );
}

function MetricCard({ icon: Icon, label, value, unit, sub, status, delta, ring, ringColor }) {
  return (
    <Card className="relative overflow-hidden">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-500 dark:text-slate-400">
          <Icon className="h-4 w-4" />
          {label}
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-4xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
            {value}
            <span className="ml-1 text-lg font-normal text-slate-400">{unit}</span>
          </div>
          <div className="mt-1 flex flex-wrap text-xs text-slate-500 dark:text-slate-400">
            {sub}
            {delta != null && (
              <span className="ml-2 whitespace-nowrap tabular-nums">
                {delta >= 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(1)} vs 1h ago
              </span>
            )}
          </div>
        </div>
        {ring != null && <Ring value={ring} color={ringColor} />}
      </div>
    </Card>
  );
}

function Skeleton({ className }) {
  return <div className={cx('animate-pulse rounded-xl bg-slate-200/70 dark:bg-white/5', className)} />;
}

export default function Dashboard() {
  const [theme, toggleTheme] = useTheme();
  const [status, setStatus] = useState(null);
  const [online, setOnline] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [history, setHistory] = useState([]);
  const [recent, setRecent] = useState([]);
  const [ai, setAi] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [pumpBusy, setPumpBusy] = useState(false);
  const [metric, setMetric] = useState('moisture');
  const [range, setRange] = useState(RANGES[1]);

  const { devices, loading: devicesLoading, error: devicesError, refetch } = useDevices(POLL_MS);
  const deviceList = useMemo(() => Object.values(devices || {}), [devices]);
  const device = selectedId ? devices[selectedId] : null;
  const dark = theme === 'dark';

  useEffect(() => {
    if (!selectedId && deviceList.length) setSelectedId(deviceList[0].deviceId);
  }, [deviceList, selectedId]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const s = await fetchStatus();
        if (alive) {
          setStatus(s);
          setOnline(true);
        }
      } catch {
        if (alive) setOnline(false);
      }
    };
    load();
    const t = setInterval(load, POLL_MS * 2);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const loadDeviceData = useCallback(async () => {
    if (!selectedId) return;
    try {
      const [h, r, d] = await Promise.all([
        fetchHistory(selectedId, range.days),
        fetchTelemetry(selectedId),
        getAiDecision(selectedId),
      ]);
      setHistory(h);
      setRecent(r);
      setAi(d);
    } catch {
      /* status pill already reflects connectivity */
    }
  }, [selectedId, range]);

  useEffect(() => {
    loadDeviceData();
    const t = setInterval(loadDeviceData, POLL_MS);
    return () => clearInterval(t);
  }, [loadDeviceData]);

  const hourAgo = useMemo(() => {
    if (!history.length) return null;
    const target = Date.now() - 3600e3;
    return history.reduce((best, r) =>
      Math.abs(new Date(r.timestamp) - target) < Math.abs(new Date(best.timestamp) - target) ? r : best
    );
  }, [history]);
  const delta = (k) => (device && hourAgo ? device[k] - hourAgo[k] : null);

  const handlePump = async (state) => {
    if (!selectedId) return;
    setPumpBusy(true);
    try {
      await controlPump(selectedId, state, true);
      toast.success(`Pump turned ${state ? 'on' : 'off'} (manual override)`);
      await refetch();
      await loadDeviceData();
    } catch {
      toast.error('Could not reach the device');
    } finally {
      setPumpBusy(false);
    }
  };

  const handleAnalyze = async () => {
    if (!selectedId) return;
    setAiBusy(true);
    try {
      setAi(await triggerAnalysis(selectedId));
      toast.success('Fresh recommendation ready');
    } catch {
      toast.error('AI analysis failed');
    } finally {
      setAiBusy(false);
    }
  };

  const mode = !online ? 'offline' : status?.mode === 'live' ? (status.mqtt_connected ? 'live' : 'connecting') : 'demo';
  const modeBadge = {
    live: { tone: 'good', dot: 'bg-emerald-500 animate-pulse', text: 'Live · MQTT' },
    connecting: { tone: 'warn', dot: 'bg-amber-500 animate-pulse', text: 'Connecting to broker' },
    demo: { tone: 'info', dot: 'bg-sky-500 animate-pulse', text: CLIENT_DEMO ? 'Demo · simulated in browser' : 'Demo · simulated sensors' },
    offline: { tone: 'bad', dot: 'bg-rose-500', text: 'Backend offline' },
  }[mode];

  const ms = device ? moistureStatus(device.moisture) : null;
  const metricColor = (k) => (dark ? METRICS[k].dark : METRICS[k].light);

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
      <Toaster
        position="bottom-right"
        toastOptions={{ style: dark ? { background: '#0f172a', color: '#e2e8f0', border: '1px solid rgba(255,255,255,.08)' } : {} }}
      />
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-emerald-400/20 blur-3xl dark:bg-emerald-500/10" />
        <div className="absolute top-1/3 -right-20 h-96 w-96 rounded-full bg-sky-400/20 blur-3xl dark:bg-sky-500/10" />
      </div>

      {/* Top bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/70 backdrop-blur-xl dark:border-white/[0.06] dark:bg-[#070b14]/70">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5" aria-label="Back to project page">
            <ArrowLeftIcon className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-lg shadow-emerald-500/30">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
              </svg>
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold">Smart Greenhouse</div>
              <div className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">Irrigation control center</div>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Badge tone={modeBadge.tone} dot={modeBadge.dot}>
              <span className="hidden sm:inline">{modeBadge.text}</span>
              <span className="sm:hidden">{modeBadge.text.split(' · ')[0]}</span>
            </Badge>
            {status && (
              <span className="hidden md:inline-flex">
                <Badge tone="muted">
                  <SparklesIcon className="h-3.5 w-3.5" />
                  {status.ai_provider === 'gemini' ? 'Gemini AI' : 'Rule engine'}
                </Badge>
              </span>
            )}
            <button
              onClick={toggleTheme}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/5"
              aria-label="Toggle colour theme"
            >
              {dark ? <SunIcon className="h-5 w-5" /> : <MoonIcon className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Device switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Greenhouse overview</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {device ? `Last reading ${formatDistanceToNowStrict(new Date(device.timestamp))} ago` : 'Waiting for telemetry'}
            </p>
          </div>
          <div className="flex min-h-[42px] w-full max-w-full gap-1 sm:w-auto overflow-x-auto rounded-xl border border-slate-200 bg-white/70 p-1 dark:border-white/[0.06] dark:bg-slate-900/60">
            {deviceList.map((d) => (
              <button
                key={d.deviceId}
                onClick={() => setSelectedId(d.deviceId)}
                className={cx(
                  'flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition',
                  d.deviceId === selectedId
                    ? 'bg-slate-900 text-white shadow dark:bg-white dark:text-slate-900'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'
                )}
              >
                <span className={cx('h-2 w-2 rounded-full', d.pumpState ? 'bg-sky-400' : 'bg-emerald-400')} />
                {d.deviceId}
              </button>
            ))}
          </div>
        </div>

        {!device ? (
          devicesLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-36" />
              ))}
            </div>
          ) : (
            <Card className="py-16 text-center">
              <CpuChipIcon className="mx-auto h-10 w-10 text-slate-400" />
              <p className="mt-3 font-medium">{devicesError ? 'Cannot reach the backend' : 'No devices connected yet'}</p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {devicesError ? 'Start it with ./run.sh backend (or DEMO_MODE=1).' : 'Power on an ESP8266 node or start the backend in demo mode.'}
              </p>
            </Card>
          )
        ) : (
          <>
            {/* Live sensor cards */}
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                icon={BeakerIcon}
                label="Soil moisture"
                value={device.moisture.toFixed(1)}
                unit="%"
                sub="Capacitive probe"
                status={ms}
                delta={delta('moisture')}
                ring={device.moisture}
                ringColor={metricColor('moisture')}
              />
              <MetricCard
                icon={FireIcon}
                label="Temperature"
                value={device.temperature.toFixed(1)}
                unit="°C"
                sub="DHT11"
                status={tempStatus(device.temperature)}
                delta={delta('temperature')}
              />
              <MetricCard
                icon={CloudIcon}
                label="Air humidity"
                value={device.humidity.toFixed(0)}
                unit="%"
                sub="DHT11"
                status={humidityStatus(device.humidity)}
                delta={delta('humidity')}
                ring={device.humidity}
                ringColor={metricColor('humidity')}
              />
              <MetricCard
                icon={BoltIcon}
                label="Water tank"
                value={toMl(device.waterLevel)}
                unit={`/ ${TANK_CAPACITY_ML} ml`}
                sub={`${device.waterLevel.toFixed(0)}% · HC-SR04`}
                status={tankStatus(device.waterLevel)}
                ring={device.waterLevel}
                ringColor={metricColor('waterLevel')}
              />
            </section>

            <section className="grid gap-6 lg:grid-cols-3">
              {/* History chart */}
              <Card className="min-w-0 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(METRICS).map(([k, m]) => (
                      <button
                        key={k}
                        onClick={() => setMetric(k)}
                        className={cx(
                          'rounded-lg px-3 py-1.5 text-sm font-medium transition',
                          metric === k
                            ? 'bg-slate-100 text-slate-900 dark:bg-white/10 dark:text-white'
                            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-white/5">
                    {RANGES.map((r) => (
                      <button
                        key={r.key}
                        onClick={() => setRange(r)}
                        className={cx(
                          'rounded-md px-2.5 py-1 text-xs font-semibold transition',
                          range.key === r.key
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                            : 'text-slate-500 dark:text-slate-400'
                        )}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
                {metric === 'moisture' && (
                  <div className="mt-3 flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <span className="h-0.5 w-4 rounded" style={{ background: metricColor('moisture') }} /> Soil moisture
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-3 w-3 rounded-sm bg-slate-400/25" /> Pump running
                    </span>
                  </div>
                )}
                <div className="mt-4 h-72">
                  {history.length ? (
                    <Suspense fallback={<Skeleton className="h-full" />}>
                      <HistoryChart rows={history} metric={metric} theme={theme} />
                    </Suspense>
                  ) : (
                    <Skeleton className="h-full" />
                  )}
                </div>
              </Card>

              {/* Pump + AI */}
              <div className="min-w-0 space-y-6">
                <Card>
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold">Water pump</h2>
                    <Badge tone={ai?.manual_override ? 'warn' : 'muted'}>{ai?.manual_override ? 'Manual override' : 'Automatic'}</Badge>
                  </div>
                  <div className="mt-4 flex items-center gap-4">
                    <div
                      className={cx(
                        'relative grid h-16 w-16 place-items-center rounded-2xl transition',
                        device.pumpState ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/40' : 'bg-slate-100 text-slate-400 dark:bg-white/5'
                      )}
                    >
                      {device.pumpState && <span className="absolute inset-0 animate-ping rounded-2xl bg-sky-400/30" />}
                      <svg viewBox="0 0 24 24" className="relative h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <path d="M12 2.7S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2.7 12 2.7Z" />
                      </svg>
                    </div>
                    <div>
                      <div className="text-2xl font-semibold">{device.pumpState ? 'Running' : 'Idle'}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">12 V pump via relay (D5)</div>
                    </div>
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-2">
                    <button
                      disabled={pumpBusy || device.pumpState}
                      onClick={() => handlePump(true)}
                      className="rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Turn on
                    </button>
                    <button
                      disabled={pumpBusy || !device.pumpState}
                      onClick={() => handlePump(false)}
                      className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:hover:bg-white/5"
                    >
                      Turn off
                    </button>
                  </div>
                </Card>

                <Card className="relative overflow-hidden">
                  <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-gradient-to-br from-violet-500/20 to-emerald-500/20 blur-2xl" />
                  <div className="relative flex items-center justify-between">
                    <h2 className="flex items-center gap-2 text-sm font-semibold">
                      <SparklesIcon className="h-4 w-4 text-violet-500" /> AI recommendation
                    </h2>
                    <button
                      onClick={handleAnalyze}
                      disabled={aiBusy}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-white/5"
                      aria-label="Re-analyze"
                    >
                      <ArrowPathIcon className={cx('h-4 w-4', aiBusy && 'animate-spin')} />
                    </button>
                  </div>
                  {ai && ai.pump_decision != null ? (
                    <div className="relative mt-4">
                      <div className="flex items-center gap-2">
                        <Badge tone={ai.pump_decision ? 'info' : 'good'} dot={ai.pump_decision ? 'bg-sky-500' : 'bg-emerald-500'}>
                          {ai.pump_decision ? 'Irrigate now' : 'Hold irrigation'}
                        </Badge>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {ai.provider === 'gemini' ? 'Gemini' : 'Rule engine'}
                          {ai.decided_at && ` · ${format(new Date(ai.decided_at), 'HH:mm:ss')}`}
                        </span>
                      </div>
                      <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{ai.reasoning}</p>
                      {ai.pump_decision !== device.pumpState && (
                        <button
                          onClick={() => handlePump(ai.pump_decision)}
                          className="mt-4 w-full rounded-xl bg-gradient-to-r from-violet-600 to-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/20 transition hover:opacity-90"
                        >
                          Apply recommendation
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4 space-y-2">
                      <Skeleton className="h-4 w-1/3" />
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-2/3" />
                    </div>
                  )}
                </Card>
              </div>
            </section>

            <section className="grid gap-6 lg:grid-cols-3">
              {/* Device health */}
              <Card>
                <h2 className="text-sm font-semibold">Node health</h2>
                <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
                  {[
                    { icon: SignalIcon, k: 'WiFi signal', v: device.rssi != null ? `${device.rssi} dBm` : '—' },
                    { icon: CpuChipIcon, k: 'Free heap', v: device.freeHeap != null ? `${(device.freeHeap / 1024).toFixed(1)} KB` : '—' },
                    { icon: BoltIcon, k: 'Uptime', v: device.uptime != null ? `${Math.floor(device.uptime / 3600)}h ${Math.floor((device.uptime % 3600) / 60)}m` : '—' },
                    { icon: CloudIcon, k: 'Storage', v: status?.storage ?? '—' },
                  ].map(({ icon: I, k, v }) => (
                    <div key={k} className="rounded-xl bg-slate-50 p-3 dark:bg-white/[0.03]">
                      <dt className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <I className="h-3.5 w-3.5" />
                        {k}
                      </dt>
                      <dd className={cx('mt-1 font-semibold tabular-nums', k === 'Storage' && 'capitalize')}>{v}</dd>
                    </div>
                  ))}
                </dl>
              </Card>

              {/* Recent readings (table view of the chart data) */}
              <Card className="min-w-0 lg:col-span-2">
                <h2 className="text-sm font-semibold">Recent readings</h2>
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-4 font-medium">Time</th>
                        <th className="py-2 pr-4 text-right font-medium">Moisture</th>
                        <th className="py-2 pr-4 text-right font-medium">Temp</th>
                        <th className="py-2 pr-4 text-right font-medium">Humidity</th>
                        <th className="py-2 pr-4 text-right font-medium">Tank</th>
                        <th className="py-2 text-right font-medium">Pump</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {recent.slice(0, 6).map((r, i) => (
                        <tr key={`${r.timestamp}-${i}`} className="tabular-nums">
                          <td className="py-2 pr-4 text-slate-500 dark:text-slate-400">{format(new Date(r.timestamp), 'HH:mm:ss')}</td>
                          <td className="py-2 pr-4 text-right">{r.moisture.toFixed(1)}%</td>
                          <td className="py-2 pr-4 text-right">{r.temperature.toFixed(1)}°C</td>
                          <td className="py-2 pr-4 text-right">{r.humidity.toFixed(0)}%</td>
                          <td className="py-2 pr-4 text-right">{toMl(r.waterLevel)} ml</td>
                          <td className="py-2 text-right">
                            <Badge tone={r.pumpState ? 'info' : 'muted'}>{r.pumpState ? 'On' : 'Off'}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </section>
          </>
        )}
        <footer className="pb-4 pt-2 text-center text-xs text-slate-400">
          Smart Greenhouse · Yarmouk University graduation project · ESP8266 · MQTT · FastAPI · React · Gemini
        </footer>
      </main>
    </div>
  );
}
