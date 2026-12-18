# SAFETRIX

SAFETRIX is an experimental control centre for assistive smart glasses. It is not a replacement for a white cane or other established mobility aids, and it does not guarantee safety.

## Features

- **Dashboard:** Live ultrasonic distance, sensor/buzzer status, warning states, event history, and hardware commands.
- **Hardware:** ESP32 USB Serial at 115200 baud and Bluetooth LE using the configured SAFETRIX UUIDs.
- **Obstacles:** Session distance chart and configurable warning thresholds. Alerts are local to the browser/ESP32; no AI request is used for immediate alerts.
- **Navigation:** Permission-based GPS, destination search, walking route requests, route steps, and spoken upcoming directions.
- **AI Vision:** User-started camera preview, explicit still-image capture, and on-demand AI description.
- **Assistant:** Text and supported browser speech input; responses receive current sensor/GPS context and an image only when explicitly selected.
- **Settings:** Locally saved obstacle thresholds, voice controls, language, and optional emergency phone shortcut.

Navigation uses OpenStreetMap search and OpenRouteService walking directions. AI and walking directions require server-side API keys; without them, the UI shows setup errors rather than mock results.
Browser threshold settings affect the web dashboard and voice alerts only; the ESP32 firmware's local buzzer thresholds are configured in the sketch.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Web Serial and Web Bluetooth require a supported browser and a secure context (HTTPS or localhost). The browser must run on the computer with the USB device attached.

## Server environment

Copy `.env.example` to `.env.local` and add keys only on the server:

```bash
cp .env.example .env.local
```

- `OPENAI_API_KEY`: Enables the server-side AI assistant and image analysis.
- `ORS_API_KEY`: Enables real walking routes through OpenRouteService.

Never use `NEXT_PUBLIC_` for secrets. For Vercel, add these values under the project’s Environment Variables and redeploy. The API routes validate requests and return explicit errors when providers are unavailable.

## ESP32 firmware

The sketch is in `firmware/safetrix`. Use the VS Code command palette → **Tasks: Run Task** → **Arduino: Compile SAFETRIX ESP32** or **Arduino: Upload SAFETRIX ESP32**. Upload prompts for the serial port and defaults to `COM3`; on Linux, use a port such as `/dev/ttyUSB0` or `/dev/ttyACM0`.

Install Arduino CLI and the Espressif board core:

```bash
arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core update-index
arduino-cli core install esp32:esp32
```

The firmware uses the ESP32 Arduino core BLE library. It advertises as `SAFETRIX-ESP32` with service UUID `4fafc201-1fb5-459e-8fcc-c5c9c331914b` and characteristic UUID `beb5483e-36e1-4688-b7f5-ea07361b26a8`.

Direct commands:

```bash
cd firmware/safetrix
arduino-cli compile --fqbn esp32:esp32:esp32 .
arduino-cli upload -p COM3 --fqbn esp32:esp32:esp32 .
```

It emits newline-delimited readings such as:

```text
{"distance_cm":45.2,"sensor":"ok","buzzer":"on"}
```

Commands include `START_MONITORING`, `STOP_MONITORING`, `BUZZER_TEST`, and `BUZZER_OFF`. Start/stop control telemetry only; local obstacle detection and buzzer operation continue without the browser connection. `BUZZER_OFF` stops a manual buzzer test, not local obstacle alerts.

### Prototype wiring

- HC-SR04 VCC → VIN/5V; GND → GND
- TRIG → GPIO 5
- ECHO → GPIO 18 through a voltage divider
- Buzzer positive → GPIO 19 through an appropriate driver; negative → GND

## Safety and privacy

- The ultrasonic sensor is one forward-facing sensor and cannot tell whether turning is safe.
- `NO_ECHO` is an unavailable reading, never a safe state.
- AI may miss hazards and must not be used for immediate obstacle detection.
- Camera access starts only after permission. A frame is uploaded for analysis only after explicit capture and request.
- GPS is read only after permission. Navigation instructions come from the configured routing service and are not hazard detection.
- The prototype is experimental; use established mobility aids and independent judgment.

## Deployment

Vercel supports this Next.js app directly. Deploy with HTTPS enabled; Web Serial, Bluetooth, camera, and geolocation browser APIs require secure contexts and user permission.
