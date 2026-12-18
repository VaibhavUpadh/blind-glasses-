# SAFETRIX

SAFETRIX is an experimental, mobile-first web control centre for AI-powered assistive smart glasses. It is not a replacement for a white cane or established mobility aid.

## Phase 1

The current implementation includes:

- A responsive SAFETRIX dashboard for desktop and mobile
- USB Serial connection through the Web Serial API at 115200 baud
- JSON sensor parsing and numeric-line fallback
- Live distance, sensor, buzzer, and connection status
- Safe, caution, warning, critical, and unavailable states
- Serial command controls for the ESP32 protocol
- Voice test, monitoring controls, and incoming serial log

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in Chrome or Edge. Web Serial is available only in a secure context (HTTPS or localhost).

## ESP32 serial protocol

The ESP32 should emit newline-delimited readings:

```text
{"distance_cm":45.2,"sensor":"ok","buzzer":"on"}
```

Plain numeric readings such as `45.2` are also accepted. The application never presents `NO_ECHO` or any other invalid reading as safe; it shows sensor status as unavailable.

Commands sent by the dashboard:

```text
{"command":"START_MONITORING"}
{"command":"STOP_MONITORING"}
{"command":"BUZZER_TEST"}
{"command":"BUZZER_OFF"}
```

The firmware should return acknowledgement lines as JSON or plain text. Obstacle detection and the buzzer must remain independent of the web connection.

### Prototype wiring

- HC-SR04 VCC -> VIN/5V
- HC-SR04 GND -> GND
- HC-SR04 TRIG -> ESP32 GPIO 5
- HC-SR04 ECHO -> ESP32 GPIO 18 through an appropriate voltage divider
- Buzzer positive -> ESP32 GPIO 19 through an appropriate electrical driver
- Buzzer negative -> GND

## Browser support

- USB Serial: Chrome and Edge on desktop; support varies on Android and is generally unavailable on iOS.
- Bluetooth: browser support varies and requires HTTPS.
- Camera, geolocation, speech recognition, and speech synthesis require supported browsers and user permissions.

## Deployment

```bash
npm run build
npm start
```

Deploy on Vercel with HTTPS enabled. The Web Serial and Web Bluetooth APIs require a secure origin.

## Environment variables

No API key is required for the Phase 1 dashboard. Copy `.env.example` before adding server-side AI, routing, or other remote services:

```bash
cp .env.example .env.local
```

Never expose API secrets through `NEXT_PUBLIC_*` variables.
