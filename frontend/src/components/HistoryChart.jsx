import React, { useMemo } from 'react';
import {
  Chart as ChartJS,
  LinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { format } from 'date-fns';

ChartJS.register(LinearScale, PointElement, LineElement, Filler, Tooltip);

// One metric per chart (no dual axes). Colours are validated categorical slots,
// stepped separately for light and dark surfaces.
export const METRICS = {
  moisture: { label: 'Soil moisture', unit: '%', min: 0, max: 100, light: '#00b894', dark: '#00a888' },
  temperature: { label: 'Temperature', unit: '°C', light: '#f47230', dark: '#e76624' },
  humidity: { label: 'Humidity', unit: '%', min: 0, max: 100, light: '#257de0', dark: '#338ced' },
  waterLevel: { label: 'Water tank', unit: '%', min: 0, max: 100, light: '#6a4ce2', dark: '#9887ef' },
};

export default function HistoryChart({ rows, metric, theme }) {
  const m = METRICS[metric];
  const dark = theme === 'dark';
  const color = dark ? m.dark : m.light;
  const grid = dark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';
  const tick = dark ? '#94a3b8' : '#64748b';

  const data = useMemo(() => {
    const points = rows.map((r) => ({ x: new Date(r.timestamp).getTime(), y: r[metric] }));
    const datasets = [
      {
        label: m.label,
        data: points,
        borderColor: color,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 5,
        pointHoverBorderWidth: 2,
        pointHoverBorderColor: dark ? '#0b1220' : '#ffffff',
        pointHoverBackgroundColor: color,
        tension: 0.35,
        fill: 'origin',
        backgroundColor: (ctx) => {
          const { chart } = ctx;
          const { ctx: c, chartArea } = chart;
          if (!chartArea) return 'transparent';
          const g = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          g.addColorStop(0, `${color}55`);
          g.addColorStop(1, `${color}00`);
          return g;
        },
      },
    ];
    if (metric === 'moisture') {
      datasets.push({
        label: 'Pump running',
        data: rows.map((r) => ({ x: new Date(r.timestamp).getTime(), y: r.pumpState ? 100 : null })),
        borderWidth: 0,
        pointRadius: 0,
        stepped: true,
        fill: 'origin',
        spanGaps: false,
        backgroundColor: dark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.10)',
      });
    }
    return { datasets };
  }, [rows, metric, color, dark, m.label]);

  const options = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: {
          type: 'linear',
          min: rows.length ? new Date(rows[0].timestamp).getTime() : undefined,
          max: rows.length ? new Date(rows[rows.length - 1].timestamp).getTime() : undefined,
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: tick,
            maxTicksLimit: 7,
            maxRotation: 0,
            autoSkipPadding: 24,
            callback: (v) => format(new Date(v), 'HH:mm'),
          },
        },
        y: {
          min: m.min,
          max: m.max,
          grid: { color: grid },
          border: { display: false },
          ticks: { color: tick, maxTicksLimit: 5, callback: (v) => `${v}${m.unit}` },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: dark ? '#0f172a' : '#ffffff',
          titleColor: dark ? '#e2e8f0' : '#0f172a',
          bodyColor: dark ? '#cbd5e1' : '#334155',
          borderColor: dark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)',
          borderWidth: 1,
          padding: 10,
          displayColors: false,
          filter: (item) => item.datasetIndex === 0,
          callbacks: {
            title: (items) => format(new Date(items[0].parsed.x), 'MMM d, HH:mm:ss'),
            label: (item) => {
              const row = rows[item.dataIndex];
              const pump = metric === 'moisture' && row ? ` · pump ${row.pumpState ? 'on' : 'off'}` : '';
              return `${m.label}: ${item.parsed.y.toFixed(1)}${m.unit}${pump}`;
            },
          },
        },
      },
    }),
    [tick, grid, dark, m, rows, metric]
  );

  return <Line data={data} options={options} />;
}
