// Client-side simulator used by the static demo build (VITE_DEMO=1).
// It mirrors the backend demo mode: two greenhouse nodes, plausible physics,
// and the same rule set the Gemini prompt uses for irrigation decisions.

const TICK_MS = 3000;
const AI_INTERVAL_MS = 30000;
const MANUAL_OVERRIDE_MS = 120000;

const nodes = {
  'greenhouse-north': { moisture: 46, water: 82, pump: false, t0: 24, rssi: -58 },
  'greenhouse-south': { moisture: 33, water: 64, pump: false, t0: 27, rssi: -67 },
};

const history = Object.fromEntries(Object.keys(nodes).map((id) => [id, []]));
const latest = {};
const decisions = {};
const manualUntil = {};
const startedAt = Date.now();
const rand = (a, b) => a + Math.random() * (b - a);
const round1 = (v) => Math.round(v * 10) / 10;

function reading(id, when, stepS) {
  const n = nodes[id];
  const hour = when.getHours() + when.getMinutes() / 60;
  const daylight = Math.sin(((hour - 6) / 24) * 2 * Math.PI);
  const temperature = n.t0 + 5 * daylight + rand(-0.3, 0.3);
  const humidity = Math.max(25, Math.min(90, 58 - 14 * daylight + rand(-1.5, 1.5)));
  if (n.pump) {
    n.moisture += (0.9 * stepS) / 3;
    n.water -= (0.5 * stepS) / 3;
  } else {
    n.moisture -= ((0.05 + Math.max(0, temperature - 22) * 0.008) * stepS) / 3;
  }
  if (n.water < 8) n.water = 95;
  n.moisture = Math.max(5, Math.min(95, n.moisture));
  n.water = Math.max(0, Math.min(100, n.water));
  return {
    deviceId: id,
    moisture: round1(n.moisture + rand(-0.4, 0.4)),
    temperature: round1(temperature),
    humidity: round1(humidity),
    waterLevel: round1(n.water),
    waterLevelMl: Math.round((n.water / 100) * 400),
    pumpState: n.pump,
    uptime: Math.round((Date.now() - startedAt) / 1000) + 5 * 3600,
    rssi: n.rssi + Math.round(rand(-3, 3)),
    freeHeap: Math.round(rand(23000, 27000)),
    timestamp: when.toISOString(),
  };
}

function ruleBased(s) {
  if (s.waterLevel < 20)
    return [false, `Water tank is low (${s.waterLevel.toFixed(0)}%), so the pump stays off to protect it.`];
  if (s.moisture > 70)
    return [false, `Soil is well watered (${s.moisture.toFixed(0)}% moisture); no irrigation needed.`];
  if (s.moisture < 30)
    return [true, `Soil moisture is ${s.moisture.toFixed(0)}%, below the 30% threshold, and the tank has ${s.waterLevel.toFixed(0)}% water. Irrigating now.`];
  if (s.moisture <= 40 && s.temperature > 30 && s.humidity < 40)
    return [true, `Moisture is borderline (${s.moisture.toFixed(0)}%) while it is hot (${s.temperature.toFixed(1)}°C) and dry (${s.humidity.toFixed(0)}% RH); a short watering prevents stress.`];
  return [false, `Conditions are balanced: ${s.moisture.toFixed(0)}% moisture, ${s.temperature.toFixed(1)}°C, ${s.humidity.toFixed(0)}% humidity. Holding irrigation.`];
}

function decide(id) {
  const s = latest[id];
  const [pump, reasoning] = ruleBased(s);
  decisions[id] = { pump, reasoning, at: new Date().toISOString() };
  if (pump !== s.pumpState && !(manualUntil[id] > Date.now())) {
    nodes[id].pump = pump;
    latest[id] = { ...s, pumpState: pump };
  }
}

function seed() {
  const now = Date.now();
  const stepMin = 5;
  for (const [id, n] of Object.entries(nodes)) {
    n.moisture += 6;
    for (let t = now - 6 * 3600e3; t < now; t += stepMin * 60e3) {
      n.pump = n.moisture < 32 || (n.pump && n.moisture < 58);
      history[id].push(reading(id, new Date(t), (stepMin * 60) / 12));
    }
    n.pump = false;
    latest[id] = reading(id, new Date(), TICK_MS / 1000);
    history[id].push(latest[id]);
    decide(id);
  }
}

function tick() {
  for (const id of Object.keys(nodes)) {
    latest[id] = reading(id, new Date(), TICK_MS / 1000);
    history[id].push(latest[id]);
    if (history[id].length > 5000) history[id].shift();
    if (Date.now() - new Date(decisions[id]?.at || 0).getTime() > AI_INTERVAL_MS) decide(id);
  }
}

seed();
setInterval(tick, TICK_MS);

const delay = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 120));
const decisionPayload = (id) => ({
  device_id: id,
  pump_decision: decisions[id].pump,
  reasoning: decisions[id].reasoning,
  provider: 'rules',
  decided_at: decisions[id].at,
  manual_override: manualUntil[id] > Date.now(),
  current_data: latest[id],
});

export const mockApi = {
  status: () =>
    delay({ mode: 'demo', mqtt_connected: false, ai_provider: 'rules', storage: 'browser', devices: 2, server_time: new Date().toISOString() }),
  devices: () => delay(latest),
  device: (id) => delay(latest[id]),
  telemetry: (id) => delay([...history[id]].reverse().slice(0, 100)),
  history: (id, days) => {
    const since = Date.now() - days * 86400e3;
    return delay(history[id].filter((r) => new Date(r.timestamp).getTime() >= since));
  },
  pump: (id, state, manual) => {
    if (manual) manualUntil[id] = Date.now() + MANUAL_OVERRIDE_MS;
    nodes[id].pump = state;
    latest[id] = { ...latest[id], pumpState: state };
    return delay({ success: true, message: `Pump command sent: ${state ? 'ON' : 'OFF'}` });
  },
  aiDecision: (id) => delay(decisionPayload(id)),
  analyze: (id) => {
    decide(id);
    return delay(decisionPayload(id));
  },
};
