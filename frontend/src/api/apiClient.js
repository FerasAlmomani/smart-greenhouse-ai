import axios from 'axios';

// Backend URL: set VITE_API_URL in frontend/.env to point at a remote backend.
const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

// VITE_DEMO=1 builds a fully static dashboard with simulated data (used for GitHub Pages).
export const CLIENT_DEMO = import.meta.env.VITE_DEMO === '1';

const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

let mock = null;
const getMock = async () => {
  if (!mock) mock = (await import('./mockApi.js')).mockApi;
  return mock;
};

const call = async (demoFn, request) => {
  if (CLIENT_DEMO) return demoFn(await getMock());
  const response = await request();
  return response.data;
};

export const fetchStatus = () => call((m) => m.status(), () => apiClient.get('/api/status'));

export const fetchDevices = () => call((m) => m.devices(), () => apiClient.get('/devices'));

export const fetchDeviceDetails = (deviceId) =>
  call((m) => m.device(deviceId), () => apiClient.get(`/devices/${deviceId}`));

export const fetchTelemetry = (deviceId) =>
  call((m) => m.telemetry(deviceId), () => apiClient.get(`/telemetry/${deviceId}`));

export const fetchHistory = (deviceId, days = 1) =>
  call(
    (m) => m.history(deviceId, days),
    () => apiClient.get('/api/readings/history', { params: { device_id: deviceId, days } })
  );

export const controlPump = (deviceId, state, manual = true) =>
  call(
    (m) => m.pump(deviceId, state, manual),
    () => apiClient.post(`/devices/${deviceId}/pump`, { pump: state, manual })
  );

export const getAiDecision = (deviceId) =>
  call((m) => m.aiDecision(deviceId), () => apiClient.get(`/devices/${deviceId}/ai-decision`));

export const triggerAnalysis = (deviceId) =>
  call((m) => m.analyze(deviceId), () => apiClient.post(`/devices/${deviceId}/analyze`));
