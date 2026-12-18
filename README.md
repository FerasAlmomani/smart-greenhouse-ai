# Smart Greenhouse AI

**An IoT greenhouse that reads its soil, air and water tank, asks an AI model whether the plants need water, and runs the pump itself.**
ESP8266 sensor node · MQTT over TLS · FastAPI · MongoDB · Google Gemini · React dashboard

Graduation project, Faculty of Information Technology & Computer Science, Yarmouk University.

[**Live demo**](https://ferasalmomani.github.io/smart-greenhouse-ai/#/dashboard) ·
[Demo video](https://github.com/FerasAlmomani/smart-greenhouse-ai/releases/download/v1.0/Smart-Greenhouse-Demo-Video.mp4) ·
[Project report (.docx)](https://github.com/FerasAlmomani/smart-greenhouse-ai/releases/download/v1.0/Smart-Irrigation-System-Report.docx) ·
[Presentation (.pptx)](https://github.com/FerasAlmomani/smart-greenhouse-ai/releases/download/v1.0/Smart-Irrigation-System-Presentation.pptx)

![Dashboard](docs/dashboard.png)

> The live demo runs entirely in your browser with simulated sensor data, so the numbers you see there are not from real hardware.

---

## Features

- **Live sensor cards**: soil moisture, temperature, air humidity and water-tank level (ml of a 400 ml tank), each with a status label and its change over the last hour.
- **History charts**: one chart per metric over 1 h, 6 h or 24 h, with the periods when the pump was running shaded on the moisture chart.
- **AI irrigation decisions**: every reading is checked against agronomic rules by Google Gemini, which answers "pump on/off" with a short explanation. Without an API key the same rules run locally.
- **Pump control**: turn the pump on or off from the dashboard. A manual command overrides automation for a configurable period, then automation takes over again.
- **Connection status**: the dashboard shows whether it is live on MQTT, connecting, in demo mode or cut off from the backend.
- **Dark and light themes**, and a layout that works on a phone.
- **Demo mode**: the whole stack runs with no hardware and no API keys (see below).
- **Firmware**: MQTT over TLS, an I²C LCD status screen, OTA updates and a fallback HTTP API on the ESP8266.

## Architecture

```mermaid
flowchart LR
    subgraph Node["ESP8266 NodeMCU"]
        S1[Capacitive soil probe] --> MCU
        S2[DHT11 temp / humidity] --> MCU
        S3[HC-SR04 tank level] --> MCU
        MCU[Firmware] --> R[Relay → 12 V pump]
        MCU --> LCD[I²C LCD 1602]
    end

    MCU -- "telemetry (JSON)" --> B[(MQTT broker<br/>HiveMQ Cloud, TLS)]
    B -- "pump command" --> MCU

    B <--> API[FastAPI backend]
    API --> DB[(MongoDB<br/>or in-memory)]
    API -- "sensor snapshot" --> AI[Google Gemini]
    AI -- "{pump, reasoning}" --> API
    API <-- "REST" --> UI[React dashboard]
```

### MQTT topics

| Topic | Direction | Example payload |
|---|---|---|
| `irrigation/esp8266/telemetry` | node → backend | `{"deviceId":"esp8266_abc123","moisture":45.2,"temperature":23.1,"humidity":65.3,"waterLevel":78.9,"pumpState":false}` |
| `irrigation/esp8266/command` | backend → node | `{"pump":true,"manual":false}` |
| `irrigation/esp8266/status` | node → backend | `{"status":"online","deviceId":"esp8266_abc123"}` |

### REST API

| Endpoint | Method | Description |
|---|---|---|
| `/api/status` | GET | Mode (live/demo), MQTT connection, AI provider, storage |
| `/devices` | GET | Latest reading of every device |
| `/devices/{id}` | GET | Latest reading of one device |
| `/devices/{id}/pump` | POST | `{"pump": true, "manual": true}` switches the pump |
| `/devices/{id}/ai-decision` | GET | Latest AI decision and its reasoning |
| `/devices/{id}/analyze` | POST | Run a fresh AI analysis now |
| `/telemetry/{id}` | GET | Last 100 readings, newest first |
| `/api/readings/history?device_id=&days=` | GET | Readings since *n* days ago, oldest first |

## Hardware

| Component | Purpose | NodeMCU pin |
|---|---|---|
| NodeMCU ESP8266 (v1.0) | Microcontroller + WiFi | |
| Capacitive soil-moisture sensor | Soil moisture | A0 |
| DHT11 | Temperature & humidity | D4 |
| HC-SR04 ultrasonic sensor | Water-tank level | TRIG D6 · ECHO D7 (via 2.2 kΩ / 1 kΩ divider) |
| 5 V relay module | Switches the pump | D5 |
| 12 V water pump | Irrigation | through the relay |
| I²C LCD 1602 (0x27) | On-device status | SDA D2 · SCL D1 |
| 5 V + 12 V supplies | Power | common ground |

Full wiring notes are in [`firmware/wiring_diagram.txt`](firmware/wiring_diagram.txt). Firmware libraries are listed in [`firmware/platformio.ini`](firmware/platformio.ini).

## Repository layout

```
backend/     FastAPI service (app.py), requirements, MQTT / Gemini test tools
firmware/    PlatformIO project for the ESP8266 (src/main.cpp, include/, wiring)
frontend/    React + Vite + Tailwind dashboard and project landing page
docs/        Screenshots
.env.example Every setting the backend reads, with placeholder values
run.sh       Helper: install | backend | frontend | demo
```

## Getting started

### Quick start: demo mode (no hardware, no keys)

```bash
git clone https://github.com/FerasAlmomani/smart-greenhouse-ai.git
cd smart-greenhouse-ai
./run.sh demo          # backend in DEMO_MODE on :8000 + dashboard on :3000
```

Open http://localhost:3000/#/dashboard.

Demo mode turns on when `DEMO_MODE=1` is set **or** when the MQTT credentials are missing. The backend then simulates two greenhouse nodes (`greenhouse-north`, `greenhouse-south`), with soil drying faster in the heat, daily temperature and humidity cycles, the tank draining while the pump runs, and six hours of history to start from. When `GEMINI_API_KEY` is not set, decisions come from a built-in rule engine that applies the same rules as the Gemini prompt, so pump automation still works.

### Running it for real

1. **Configure the backend**
   ```bash
   cp .env.example backend/.env    # then fill in the values
   ```
   | Variable | Required | Description |
   |---|---|---|
   | `MQTT_BROKER`, `MQTT_PORT`, `MQTT_USERNAME`, `MQTT_PASSWORD` | for live mode | Broker connection (TLS) |
   | `MQTT_TOPIC_BASE` | no | Defaults to `irrigation/esp8266/` |
   | `GEMINI_API_KEY`, `GEMINI_MODEL` | no | Enables Gemini decisions (default model `gemini-2.0-flash-001`) |
   | `MONGO_URI`, `MONGO_DB` | no | Stores telemetry in MongoDB; in-memory if empty |
   | `DEMO_MODE` | no | `1` forces simulated sensors |
   | `AI_MIN_INTERVAL`, `MANUAL_OVERRIDE_SECONDS` | no | How often the AI runs, how long manual commands hold |
   | `HOST`, `PORT`, `CORS_ORIGINS` | no | Server settings |

2. **Run the backend and dashboard**
   ```bash
   ./run.sh backend       # http://localhost:8000  (API docs at /docs)
   ./run.sh frontend      # http://localhost:3000
   ```
   To point the dashboard at another backend, create `frontend/.env` with `VITE_API_URL=https://your-backend`.

3. **Flash the ESP8266**
   ```bash
   cd firmware
   cp include/secrets.example.h include/secrets.h   # WiFi, MQTT and OTA credentials (git-ignored)
   pio run -t upload && pio device monitor
   ```
   Calibrate `MOISTURE_DRY` / `MOISTURE_WET` and the tank distances in `src/main.cpp` for your own sensors.

4. **Check connectivity (optional)**: `backend/tools/mqtt_test.py` and `backend/tools/test_gemini.py` read the same `.env`.

### Static demo build

`VITE_DEMO=1` builds a dashboard that simulates its data in the browser and needs no backend. The GitHub Pages site is built this way by [`.github/workflows/pages.yml`](.github/workflows/pages.yml):

```bash
cd frontend && VITE_DEMO=1 BASE_PATH=/smart-greenhouse-ai/ npm run build
```

## Screenshots

| Dashboard (light) | Mobile | Project page |
|---|---|---|
| ![Light theme](docs/dashboard-light.png) | ![Mobile](docs/dashboard-mobile.png) | ![Landing page](docs/landing.png) |

## Team & credits

Supervised by **Dr. Ra'ed M. Al-Khatib**.
Team: **Rama Almomani, Feras Almomani, Tasneem Alomari, Raghad Allaham**, Faculty of IT & CS, Yarmouk University.

Originally published at [ramaalmomanii/Smart-Greenhouse-AI](https://github.com/ramaalmomanii/Smart-Greenhouse-AI). This repository keeps the original commit history, with credentials removed, and adds the reorganised layout, demo mode and the redesigned dashboard.

## License

MIT, as declared by the original project. See [LICENSE](LICENSE).
