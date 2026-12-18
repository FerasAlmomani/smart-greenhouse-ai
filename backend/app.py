"""Smart Greenhouse / Smart Irrigation backend.

FastAPI service that
  * receives ESP8266 telemetry over MQTT (TLS),
  * stores readings in MongoDB (or in memory when no database is configured),
  * asks Google Gemini whether the pump should run, and
  * exposes a small REST API for the React dashboard.

Every credential is read from the environment (see ../.env.example).

DEMO MODE
---------
When ``DEMO_MODE=1`` is set, or when the MQTT credentials are missing, the
backend simulates two greenhouse nodes instead of connecting to a broker.
When no ``GEMINI_API_KEY`` is set, irrigation decisions come from the same
rule set the Gemini prompt uses. The dashboard therefore runs locally with
no hardware and no API keys.
"""

import asyncio
import json
import logging
import math
import os
import queue
import random
import re
import ssl
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Any, Deque, Dict, List, Optional, Tuple

import paho.mqtt.client as mqtt
import requests
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

load_dotenv()

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("irrigation_app")


# --------------------------------------------------------------------------
# Configuration (environment only, no hardcoded secrets)
# --------------------------------------------------------------------------
def _env_flag(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in {"1", "true", "yes", "on"}


MQTT_BROKER = os.getenv("MQTT_BROKER", "").strip()
MQTT_PORT = int(os.getenv("MQTT_PORT", "8883"))
MQTT_USERNAME = os.getenv("MQTT_USERNAME", "").strip()
MQTT_PASSWORD = os.getenv("MQTT_PASSWORD", "").strip()
MQTT_TOPIC_BASE = os.getenv("MQTT_TOPIC_BASE", "irrigation/esp8266/")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash-001")
MONGO_URI = os.getenv("MONGO_URI", "").strip()
MONGO_DB = os.getenv("MONGO_DB", "smart_greenhouse")

_PLACEHOLDER = re.compile(r"^(your|change|replace|xxx)", re.IGNORECASE)


def _is_set(value: str) -> bool:
    return bool(value) and not _PLACEHOLDER.match(value)


MQTT_CONFIGURED = all(_is_set(v) for v in (MQTT_BROKER, MQTT_USERNAME, MQTT_PASSWORD))
DEMO_MODE = _env_flag("DEMO_MODE") or not MQTT_CONFIGURED
AI_ENABLED = _is_set(GEMINI_API_KEY)
DEMO_INTERVAL = float(os.getenv("DEMO_INTERVAL", "3"))
AI_MIN_INTERVAL = float(os.getenv("AI_MIN_INTERVAL", "30"))
MANUAL_OVERRIDE_SECONDS = int(os.getenv("MANUAL_OVERRIDE_SECONDS", "120"))

logger.info(
    "Mode: %s | AI: %s | Storage: %s",
    "DEMO (simulated sensors)" if DEMO_MODE else f"MQTT {MQTT_BROKER}:{MQTT_PORT}",
    f"Gemini ({GEMINI_MODEL})" if AI_ENABLED else "rule-based fallback",
    "MongoDB" if _is_set(MONGO_URI) else "in-memory",
)


# --------------------------------------------------------------------------
# Data models
# --------------------------------------------------------------------------
class SensorData(BaseModel):
    deviceId: str
    moisture: float = Field(..., description="Soil moisture percentage (0-100)")
    temperature: float = Field(..., description="Temperature in Celsius")
    humidity: float = Field(..., description="Relative humidity percentage (0-100)")
    waterLevel: float = Field(..., description="Water tank level percentage (0-100)")
    pumpState: bool = Field(..., description="Current pump state (true = ON, false = OFF)")
    waterLevelMl: Optional[float] = Field(None, description="Water tank level in millilitres")
    uptime: Optional[int] = Field(None, description="Device uptime in seconds")
    rssi: Optional[int] = Field(None, description="WiFi signal strength in dBm")
    freeHeap: Optional[int] = Field(None, description="Free heap memory in bytes")
    timestamp: datetime = Field(default_factory=datetime.now)


class PumpCommand(BaseModel):
    pump: bool = Field(..., description="Desired pump state (true = ON, false = OFF)")
    manual: bool = Field(default=False, description="Whether this is a manual override")
    duration: Optional[int] = Field(None, description="Duration in seconds to run the pump")


class DeviceState:
    def __init__(self) -> None:
        self.devices: Dict[str, SensorData] = {}
        self.last_ai_decision: Dict[str, bool] = {}
        self.last_ai_reasoning: Dict[str, str] = {}
        self.last_ai_meta: Dict[str, Dict[str, Any]] = {}
        self.manual_until: Dict[str, float] = {}

    def update_device(self, device_id: str, data: SensorData) -> None:
        self.devices[device_id] = data

    def get_device(self, device_id: str) -> Optional[SensorData]:
        return self.devices.get(device_id)

    def get_all_devices(self) -> Dict[str, SensorData]:
        return self.devices

    def set_ai_decision(self, device_id: str, decision: bool, reasoning: str, provider: str) -> None:
        self.last_ai_decision[device_id] = decision
        self.last_ai_reasoning[device_id] = reasoning
        self.last_ai_meta[device_id] = {"provider": provider, "decided_at": datetime.now().isoformat()}

    def get_ai_decision(self, device_id: str) -> Tuple[Optional[bool], Optional[str]]:
        return self.last_ai_decision.get(device_id), self.last_ai_reasoning.get(device_id)

    def in_manual_override(self, device_id: str) -> bool:
        return time.time() < self.manual_until.get(device_id, 0)


device_state = DeviceState()
mqtt_client: Optional[mqtt.Client] = None
mqtt_connected = False
mqtt_message_queue: "queue.Queue[Tuple[str, Dict[str, Any]]]" = queue.Queue()
_last_ai_run: Dict[str, float] = {}


# --------------------------------------------------------------------------
# Storage: MongoDB when configured, otherwise an in-memory ring buffer
# --------------------------------------------------------------------------
class MemoryStore:
    def __init__(self, maxlen: int = 5000) -> None:
        self.rows: Dict[str, Deque[Dict[str, Any]]] = defaultdict(lambda: deque(maxlen=maxlen))

    def insert(self, row: Dict[str, Any]) -> None:
        self.rows[row["deviceId"]].append(row)

    def latest(self, device_id: str, limit: int = 100) -> List[Dict[str, Any]]:
        return list(reversed(list(self.rows[device_id])[-limit:]))

    def since(self, device_id: str, since: datetime) -> List[Dict[str, Any]]:
        return [r for r in self.rows[device_id] if r["timestamp"] >= since]


class MongoStore:
    def __init__(self, uri: str, db_name: str) -> None:
        from pymongo import MongoClient  # imported lazily so pymongo stays optional

        self.collection = MongoClient(uri, serverSelectionTimeoutMS=5000)[db_name]["telemetry"]

    def insert(self, row: Dict[str, Any]) -> None:
        self.collection.insert_one(dict(row))

    def latest(self, device_id: str, limit: int = 100) -> List[Dict[str, Any]]:
        docs = list(self.collection.find({"deviceId": device_id}).sort("timestamp", -1).limit(limit))
        for doc in docs:
            doc["_id"] = str(doc["_id"])
        return docs

    def since(self, device_id: str, since: datetime) -> List[Dict[str, Any]]:
        docs = list(
            self.collection.find({"deviceId": device_id, "timestamp": {"$gte": since}}).sort("timestamp", 1)
        )
        for doc in docs:
            doc["_id"] = str(doc["_id"])
        return docs


def _make_store():
    if _is_set(MONGO_URI):
        try:
            return MongoStore(MONGO_URI, MONGO_DB)
        except Exception as exc:  # pragma: no cover - depends on network
            logger.warning("MongoDB unavailable (%s); falling back to in-memory storage", exc)
    return MemoryStore()


store = _make_store()


def record_reading(sensor_data: SensorData) -> None:
    device_state.update_device(sensor_data.deviceId, sensor_data)
    try:
        store.insert(sensor_data.model_dump())
    except Exception as exc:
        logger.error("Failed to store telemetry: %s", exc)


# --------------------------------------------------------------------------
# MQTT
# --------------------------------------------------------------------------
def on_connect(client, userdata, flags, rc, properties=None):
    global mqtt_connected
    if rc == 0:
        mqtt_connected = True
        logger.info("Connected to MQTT broker (%s:%s)", MQTT_BROKER, MQTT_PORT)
        client.subscribe(MQTT_TOPIC_BASE + "telemetry")
        client.subscribe(MQTT_TOPIC_BASE + "status")
    else:
        logger.error("Failed to connect to MQTT broker, return code: %s", rc)


def on_message(client, userdata, msg):
    try:
        mqtt_message_queue.put((msg.topic, json.loads(msg.payload.decode())))
    except Exception as exc:
        logger.error("Error decoding MQTT message: %s", exc)


def on_disconnect(client, userdata, rc, *args):
    global mqtt_connected
    mqtt_connected = False
    if rc != 0:
        logger.warning("Unexpected MQTT disconnection (code %s). Reconnecting...", rc)


async def process_mqtt_messages():
    while True:
        try:
            topic, payload = mqtt_message_queue.get_nowait()
        except queue.Empty:
            await asyncio.sleep(0.1)
            continue
        try:
            if topic == MQTT_TOPIC_BASE + "telemetry" and payload.get("deviceId"):
                sensor_data = SensorData(**payload)
                record_reading(sensor_data)
                await maybe_run_ai(sensor_data.deviceId, sensor_data)
            elif topic == MQTT_TOPIC_BASE + "status":
                logger.info("Status update: %s", payload)
        except Exception as exc:
            logger.error("Error processing MQTT message: %s", exc)
        finally:
            mqtt_message_queue.task_done()


def start_mqtt_client():
    """Blocking MQTT loop, run in a daemon thread. Reconnects on failure."""
    global mqtt_client
    while True:
        try:
            client_id = f"smart-irrigation-{int(time.time())}"
            if hasattr(mqtt, "CallbackAPIVersion"):  # paho-mqtt >= 2.0
                client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION1, client_id=client_id)
            else:
                client = mqtt.Client(client_id=client_id)
            client.username_pw_set(MQTT_USERNAME, MQTT_PASSWORD)
            context = ssl.create_default_context()
            if _env_flag("MQTT_INSECURE_TLS"):
                context.check_hostname = False
                context.verify_mode = ssl.CERT_NONE
            client.tls_set_context(context)
            client.on_connect = on_connect
            client.on_message = on_message
            client.on_disconnect = on_disconnect
            mqtt_client = client
            logger.info("Connecting to MQTT broker %s:%s...", MQTT_BROKER, MQTT_PORT)
            client.connect(MQTT_BROKER, MQTT_PORT, 60)
            client.loop_forever()
        except Exception as exc:
            logger.error("MQTT client error: %s", exc)
        time.sleep(5)


async def publish_mqtt_message(topic: str, payload: dict, qos: int = 1) -> bool:
    client = mqtt_client
    if client is None or not mqtt_connected:
        logger.error("MQTT client not connected, cannot publish message")
        return False
    try:
        info = client.publish(topic, json.dumps(payload), qos=qos)
        await asyncio.to_thread(info.wait_for_publish, 5)
        return info.is_published()
    except Exception as exc:
        logger.error("Error publishing MQTT message: %s", exc)
        return False


async def send_pump_command(device_id: str, pump_state: bool, manual: bool = True) -> bool:
    if manual:
        device_state.manual_until[device_id] = time.time() + MANUAL_OVERRIDE_SECONDS
    if DEMO_MODE:
        return simulator.set_pump(device_id, pump_state)
    command = {"pump": pump_state, "manual": manual, "timestamp": datetime.now().isoformat()}
    return await publish_mqtt_message(MQTT_TOPIC_BASE + "command", command)


# --------------------------------------------------------------------------
# Irrigation decisions: Gemini, with a deterministic rule-based fallback
# --------------------------------------------------------------------------
def rule_based_decision(s: SensorData) -> Tuple[bool, str]:
    """The same rules the Gemini prompt describes, evaluated locally."""
    if s.waterLevel < 20:
        return False, f"Water tank is low ({s.waterLevel:.0f}%), so the pump stays off to protect it."
    if s.moisture > 70:
        return False, f"Soil is well watered ({s.moisture:.0f}% moisture); no irrigation needed."
    if s.moisture < 30:
        return True, (
            f"Soil moisture is {s.moisture:.0f}%, below the 30% threshold, and the tank has "
            f"{s.waterLevel:.0f}% water. Irrigating now."
        )
    if 30 <= s.moisture <= 40 and s.temperature > 30 and s.humidity < 40:
        return True, (
            f"Moisture is borderline ({s.moisture:.0f}%) while it is hot ({s.temperature:.1f}°C) and dry "
            f"({s.humidity:.0f}% RH); a short watering prevents stress."
        )
    return False, (
        f"Conditions are balanced: {s.moisture:.0f}% moisture, {s.temperature:.1f}°C, "
        f"{s.humidity:.0f}% humidity. Holding irrigation."
    )


def _gemini_prompt(device_id: str, s: SensorData) -> str:
    return f"""
    You are an intelligent irrigation system controller.
    Analyze the following sensor data and determine if the pump should be turned ON or OFF:

    Device ID: {device_id}
    Soil Moisture: {s.moisture}% (0% = dry, 100% = saturated)
    Temperature: {s.temperature}°C
    Humidity: {s.humidity}%
    Water Tank Level: {s.waterLevel}%
    Current Pump State: {"ON" if s.pumpState else "OFF"}

    Follow these specific irrigation rules:
    1. If soil moisture < 30% AND water level > 20%, turn pump ON.
    2. If moisture is between 30-40%, and temperature is high (>30°C) and humidity is low (<40%), turn ON.
    3. If moisture > 70%, always turn OFF.
    4. If pump has been ON for more than 30 seconds and moisture hasn't increased, turn OFF.
    5. If water level is below 20%, always turn OFF.

    Return ONLY a valid JSON object in this format WITHOUT any markdown code blocks (no ```):
    {{"pump": true/false, "reasoning": "Your explanation here"}}
    """


def _parse_ai_text(text: str) -> Optional[Tuple[bool, str]]:
    text = text.strip()
    text = re.sub(r"^```(?:json)?", "", text).strip()
    text = re.sub(r"```$", "", text).strip()
    try:
        data = json.loads(text)
        return bool(data["pump"]), str(data["reasoning"])
    except Exception:
        match = re.search(r'"pump"\s*:\s*(true|false)\s*,\s*"reasoning"\s*:\s*"([^"]*)', text)
        if match:
            return match.group(1) == "true", match.group(2)[:500]
    return None


async def ask_gemini(device_id: str, s: SensorData) -> Optional[Tuple[bool, str]]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": _gemini_prompt(device_id, s)}]}],
        "generationConfig": {"temperature": 0.3, "topP": 0.8, "topK": 40, "maxOutputTokens": 150},
    }
    try:
        response = await asyncio.to_thread(
            lambda: requests.post(
                url,
                params={"key": GEMINI_API_KEY},
                json=payload,
                headers={"Content-Type": "application/json"},
                timeout=20,
            )
        )
        if response.status_code != 200:
            logger.error("Gemini API error: %s", response.status_code)
            return None
        text = response.json()["candidates"][0]["content"]["parts"][0]["text"]
        return _parse_ai_text(text)
    except Exception as exc:
        logger.error("Error calling Gemini: %s", exc)
        return None


async def process_with_ai(device_id: str, sensor_data: SensorData):
    """Decide whether the pump should run and act on it unless a manual override is active."""
    result, provider = None, "rules"
    if AI_ENABLED:
        result = await ask_gemini(device_id, sensor_data)
        provider = "gemini" if result else "rules"
    if result is None:
        result = rule_based_decision(sensor_data)

    pump_decision, reasoning = result
    device_state.set_ai_decision(device_id, pump_decision, reasoning, provider)
    _last_ai_run[device_id] = time.time()

    if pump_decision != sensor_data.pumpState and not device_state.in_manual_override(device_id):
        await send_pump_command(device_id, pump_decision, manual=False)
        logger.info("AI decision for %s: Pump %s (%s)", device_id, "ON" if pump_decision else "OFF", provider)
    return pump_decision, reasoning


async def maybe_run_ai(device_id: str, sensor_data: SensorData):
    if time.time() - _last_ai_run.get(device_id, 0) >= AI_MIN_INTERVAL:
        await process_with_ai(device_id, sensor_data)


# --------------------------------------------------------------------------
# Demo simulator
# --------------------------------------------------------------------------
class GreenhouseSimulator:
    """Physically plausible fake sensor nodes used in demo mode."""

    def __init__(self) -> None:
        self.nodes: Dict[str, Dict[str, Any]] = {
            "greenhouse-north": {"moisture": 46.0, "water": 82.0, "pump": False, "t0": 24.0, "rssi": -58},
            "greenhouse-south": {"moisture": 33.0, "water": 64.0, "pump": False, "t0": 27.0, "rssi": -67},
        }
        self.started = time.time()

    def set_pump(self, device_id: str, state: bool) -> bool:
        node = self.nodes.get(device_id)
        if node is None:
            return False
        node["pump"] = state
        current = device_state.get_device(device_id)
        if current is not None:
            device_state.update_device(device_id, current.model_copy(update={"pumpState": state}))
        return True

    def _reading(self, device_id: str, when: datetime, step_s: float) -> SensorData:
        n = self.nodes[device_id]
        hour = when.hour + when.minute / 60
        daylight = math.sin((hour - 6) / 24 * 2 * math.pi)  # peaks mid-afternoon
        temperature = n["t0"] + 5 * daylight + random.uniform(-0.3, 0.3)
        humidity = max(25.0, min(90.0, 58 - 14 * daylight + random.uniform(-1.5, 1.5)))

        if n["pump"]:
            n["moisture"] += 0.9 * step_s / 3
            n["water"] -= 0.5 * step_s / 3
        else:
            n["moisture"] -= (0.05 + max(0.0, temperature - 22) * 0.008) * step_s / 3
        if n["water"] < 8:
            n["water"] = 95.0  # tank refilled
        n["moisture"] = max(5.0, min(95.0, n["moisture"]))
        n["water"] = max(0.0, min(100.0, n["water"]))

        return SensorData(
            deviceId=device_id,
            moisture=round(n["moisture"] + random.uniform(-0.4, 0.4), 1),
            temperature=round(temperature, 1),
            humidity=round(humidity, 1),
            waterLevel=round(n["water"], 1),
            waterLevelMl=round(n["water"] / 100 * 400),
            pumpState=n["pump"],
            uptime=int(time.time() - self.started) + 3600 * 5,
            rssi=n["rssi"] + random.randint(-3, 3),
            freeHeap=random.randint(23000, 27000),
            timestamp=when,
        )

    def seed_history(self, hours: int = 6, step_minutes: int = 5) -> None:
        """Pre-fill a few hours of history, including irrigation cycles, so charts are not empty."""
        now = datetime.now()
        for device_id, node in self.nodes.items():
            node["moisture"] += 6
            t = now - timedelta(hours=hours)
            while t < now:
                node["pump"] = node["moisture"] < 32 or (node["pump"] and node["moisture"] < 58)
                reading = self._reading(device_id, t, step_minutes * 60 / 12)
                store.insert(reading.model_dump())
                t += timedelta(minutes=step_minutes)
            node["pump"] = False

    async def run(self) -> None:
        while True:
            for device_id in self.nodes:
                reading = self._reading(device_id, datetime.now(), DEMO_INTERVAL)
                record_reading(reading)
                await maybe_run_ai(device_id, reading)
            await asyncio.sleep(DEMO_INTERVAL)


simulator = GreenhouseSimulator()


# --------------------------------------------------------------------------
# App
# --------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(_: FastAPI):
    tasks = []
    if DEMO_MODE:
        simulator.seed_history()
        tasks.append(asyncio.create_task(simulator.run()))
        logger.info("Demo simulator started")
    else:
        tasks.append(asyncio.create_task(process_mqtt_messages()))
        threading.Thread(target=start_mqtt_client, daemon=True).start()
        logger.info("MQTT background thread started")
    yield
    for task in tasks:
        task.cancel()
    if mqtt_client is not None:
        mqtt_client.disconnect()


app = FastAPI(
    title="Smart Irrigation System",
    description="IoT-based irrigation system with ESP8266 and Gemini integration",
    version="1.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",")],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _require_device(device_id: str) -> SensorData:
    device = device_state.get_device(device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")
    return device


def _decision_payload(device_id: str, decision, reasoning, device: SensorData) -> Dict[str, Any]:
    meta = device_state.last_ai_meta.get(device_id, {})
    return {
        "device_id": device_id,
        "pump_decision": decision,
        "reasoning": reasoning,
        "provider": meta.get("provider"),
        "decided_at": meta.get("decided_at"),
        "manual_override": device_state.in_manual_override(device_id),
        "current_data": device,
    }


@app.get("/")
async def root():
    return {"message": "Smart Irrigation System API"}


@app.get("/api/status")
async def get_status():
    return {
        "mode": "demo" if DEMO_MODE else "live",
        "mqtt_connected": mqtt_connected,
        "ai_provider": "gemini" if AI_ENABLED else "rules",
        "storage": type(store).__name__.replace("Store", "").lower(),
        "devices": len(device_state.devices),
        "server_time": datetime.now().isoformat(),
    }


@app.get("/devices")
async def get_devices():
    return device_state.get_all_devices()


@app.get("/devices/{device_id}")
async def get_device(device_id: str):
    return _require_device(device_id)


@app.post("/devices/{device_id}/pump")
async def control_pump(device_id: str, command: PumpCommand):
    _require_device(device_id)
    if not await send_pump_command(device_id, command.pump, command.manual):
        raise HTTPException(status_code=500, detail="Failed to send pump command")
    return {"success": True, "message": f"Pump command sent: {'ON' if command.pump else 'OFF'}"}


@app.get("/devices/{device_id}/ai-decision")
async def get_ai_decision(device_id: str):
    device = _require_device(device_id)
    decision, reasoning = device_state.get_ai_decision(device_id)
    if decision is None:
        decision, reasoning = await process_with_ai(device_id, device)
    return _decision_payload(device_id, decision, reasoning, device)


@app.post("/devices/{device_id}/analyze")
async def force_ai_analysis(device_id: str):
    device = _require_device(device_id)
    decision, reasoning = await process_with_ai(device_id, device)
    if decision is None:
        raise HTTPException(status_code=500, detail="Failed to get AI decision")
    return _decision_payload(device_id, decision, reasoning, device)


@app.get("/telemetry/{device_id}")
async def get_telemetry(device_id: str, limit: int = 100):
    return store.latest(device_id, min(max(limit, 1), 1000))


@app.get("/api/readings/history")
async def get_readings_history(device_id: str, days: float = 7):
    return store.since(device_id, datetime.now() - timedelta(days=days))


if __name__ == "__main__":
    import uvicorn

    reload = _env_flag("RELOAD")
    uvicorn.run(
        "app:app" if reload else app,
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "8000")),
        reload=reload,
    )
