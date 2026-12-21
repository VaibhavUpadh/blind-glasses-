# SAFETRIX

SAFETRIX is an experimental control centre for assistive smart glasses. It is not a replacement for a white cane or other established mobility aids, and it does not guarantee safety.

## Features

- **Dashboard:** Live ultrasonic distance, sensor/buzzer status, warning states, event history, and hardware commands.
- **Hardware:** One shared ESP32 sensor feed selectable over USB Serial, Bluetooth LE, local station/AP Wi-Fi, authenticated HTTPS cloud relay, or optional MQTT over TLS/WSS.
- **Wi-Fi Setup:** A separate page provisions network credentials to the ESP32 over authenticated BLE and displays connection state and IP address.
- **Obstacles:** Session distance chart and configurable warning thresholds. Alerts are local to the browser/ESP32; no AI request is used for immediate alerts.
- **Navigation:** Permission-based GPS, destination search, walking route requests, route steps, and spoken upcoming directions.
- **AI Vision:** Local Python/PyTorch YOLO11n webcam detection with tracked, labelled bounding boxes; the forward ESP32 range stays separate.
- **Assistant:** Typed, automatic tap-to-talk, and opt-in “Hey SAFETRIX” voice questions; common object and sensor questions use current local readings, with spoken answers and a stop-speaking control.
- **Settings:** Locally saved obstacle thresholds, voice controls, language, and optional emergency phone shortcut.

Navigation uses OpenStreetMap search and OpenRouteService walking directions through its current `api.heigit.org` endpoint. Common scene and sensor answers are generated from live local data. Detailed image questions and general cloud AI answers use the Mesh API with Gemini 2.5 Pro or DeepSeek V4 Flash and require `MESH_API_KEY`; walking directions require `ORS_API_KEY`. Missing keys and unavailable services produce explicit errors rather than mock results.
The Assistant supports opt-in “Hey SAFETRIX” listening and tap-to-talk in browsers that provide speech recognition. Listening requires microphone permission and an open, active page; browser speech recognition may send audio to the browser provider for transcription and may require internet. SAFETRIX does not store microphone recordings. Spoken answers use the browser’s speech output device, so connect/select headphones in the device or browser settings.
Browser threshold settings affect the web dashboard and voice alerts only; the ESP32 firmware's local buzzer thresholds are configured in the sketch.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. Web Serial and Web Bluetooth require a supported browser and a secure context (HTTPS or localhost). The browser must run on the computer with the USB device attached.

### Local AI vision backend

Install the Python service and CPU PyTorch dependencies using the [vision backend setup guide](./vision_backend/README.md). Initial package and model-weight downloads require internet; after they are cached, object detection runs locally. Start it from PowerShell with one command: `.\vision_backend\start.ps1`. Then open **AI Vision** and select **Connect local AI**; the webcam opens only after this explicit action. The official YOLO11n weights are downloaded automatically on first connection. The service binds to loopback only; an HTTPS-hosted dashboard may require Chrome's **Local network access** permission.

The backend processes webcam frames locally. Images are sent to the configured Mesh AI provider only after requesting a detailed visual answer or analyzing a captured frame. The standard YOLO COCO model does not recognize every object (including doors), and image positions are not physical distances. The ESP32 sensor reading is provided by the dashboard's active USB/BLE/Wi-Fi transport and remains an independent forward measurement.

## Server environment

Copy `.env.example` to `.env.local` and add keys only on the server:

```bash
cp .env.example .env.local
```

- `MESH_API_KEY`: Enables detailed visual and general assistant requests through Mesh API. Gemini 2.5 Pro is used for image requests; DeepSeek V4 Flash is the default text model. The local YOLO scene summary and direct sensor-distance response do not require this key.
- `ORS_API_KEY`: Enables real walking routes through OpenRouteService.
- `NEXT_PUBLIC_SAFETRIX_VISION_URL`: Optional public URL for the local vision service; defaults to `http://127.0.0.1:8765`. This is not a secret.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: Store short-lived remote sensor readings and queued commands.
- `SAFETRIX_DEVICE_TOKEN`: A long random device credential embedded in the private ESP32 secrets header.
- `SAFETRIX_WEB_TOKEN`: A separate long random key entered in the dashboard Hardware page for remote access.

Never use `NEXT_PUBLIC_` for secrets. For remote Wi-Fi, create an Upstash Redis database and add these values under Vercel Project → Settings → Environment Variables, then redeploy. Generate separate random values for the device and web tokens. The browser keeps the web token only in its current tab session. The API routes validate requests and return explicit errors when providers are unavailable.

### Deploy to Vercel

Import the GitHub repository into Vercel and keep the detected **Next.js** framework and `npm run build` build command. Add the server environment variables above to the intended Vercel environments, then deploy; redeploy after changing environment variables. Once Git integration is enabled, pushes to the configured production branch deploy automatically. BLE Wi-Fi provisioning sends credentials directly between the browser and ESP32 and does not require adding Wi-Fi passwords to Vercel.

## ESP32 firmware

The sketch is in `firmware/safetrix`. Use the VS Code command palette → **Tasks: Run Task** → **Arduino: Compile SAFETRIX ESP32** or **Arduino: Upload SAFETRIX ESP32**. Tasks use the 3 MB **Huge APP** partition because combined Wi-Fi, TLS, and BLE firmware exceeds the normal 1.2 MB app partition. This partition disables OTA updates. Upload prompts for the actual serial port; common examples are `COM4`, `/dev/ttyUSB0`, or `/dev/ttyACM0`.

The firmware creates a password-protected `SAFETRIX-XXXX` Wi-Fi setup AP with a local configuration page at `http://192.168.4.1/`; see [firmware setup and the hardware test checklist](./firmware/safetrix/README.md). Direct local HTTP may be blocked from the HTTPS hosted site by browser security. The cloud relay uses authenticated HTTPS; MQTT/TLS and MQTT-over-WSS are optional and require a configured broker and its CA/credentials. Only one transport is selected as the dashboard's live source at a time. The firmware builds, but the transport checklist still requires verification on physical ESP32 hardware.

Install Arduino CLI and the Espressif board core:

```bash
arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core update-index
arduino-cli core install esp32:esp32
arduino-cli lib install PubSubClient
```

The firmware uses the ESP32 Arduino core BLE library. It advertises as `SAFETRIX-ESP32` with service UUID `4fafc201-1fb5-459e-8fcc-c5c9c331914b`, read/notify distance characteristic `beb5483e-36e1-4688-b7f5-ea07361b26a8`, writable command characteristic `beb5483f-36e1-4688-b7f5-ea07361b26a8`, authenticated Wi-Fi provisioning characteristic `beb54840-36e1-4688-b7f5-ea07361b26a8`, and Wi-Fi status characteristic `beb54841-36e1-4688-b7f5-ea07361b26a8`.

### Wi-Fi setup

Copy `firmware/safetrix/arduino_secrets.example.h` to the ignored `arduino_secrets.h`, replace the setup AP password with a unique value of at least 12 characters, then compile and upload. For BLE Wi-Fi setup, open the USB Serial Monitor at 115200 baud and note the temporary pairing passkey printed at boot. In the deployed or local dashboard, open **Wi-Fi Setup**, connect to `SAFETRIX-ESP32`, enter that passkey only if the operating system prompts, then submit the SSID and password. The form clears after sending; the browser does not log or persist the Wi-Fi password. BLE uses bonded, authenticated encryption for this write. The ESP32 stores the network credentials locally in NVS and returns connecting/connected/failed status plus its station IP over BLE. Submit another network at any time to change it.

The password-protected `SAFETRIX-XXXX` access point and `http://192.168.4.1/` configuration page remain available as a local fallback. Credentials entered there are saved on-device and are not sent to SAFETRIX cloud services. Once station mode connects, the ESP32 prints its IP and serves local status/command APIs. The remote hosted relay uses authenticated HTTPS over TLS and requires the Upstash/Vercel variables above.

Optional MQTT uses TLS from the ESP32 and WSS from the browser. Configure the broker host, CA certificate, credentials and topic in the private firmware header; enter the secure WebSocket URL and a least-privilege browser account in the Hardware page. Local direct HTTP can be blocked when the dashboard is served over public HTTPS; use the HTTPS relay or MQTT/WSS in that case. The firmware test checklist is in [firmware/safetrix/README.md](./firmware/safetrix/README.md).

Direct commands:

```bash
cd firmware/safetrix
arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=huge_app .
arduino-cli upload -p PORT --fqbn esp32:esp32:esp32:PartitionScheme=huge_app .
```

Replace `PORT` with the actual board port. Do not assume a fixed COM port.

In Arduino IDE, choose **Huge APP (3MB No OTA/1MB SPIFFS)** for **Partition Scheme** before uploading.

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
- The local Python service starts camera access only after you connect it from AI Vision; OS camera permission may be required. Camera detection stays on the laptop. A frame is sent to Mesh only after a detailed visual request or explicit image analysis.
- GPS is read only after permission. Navigation instructions come from the configured routing service and are not hazard detection.
- The prototype is experimental; use established mobility aids and independent judgment.

## Deployment

Vercel supports this Next.js app directly. Deploy with HTTPS enabled; Web Serial, Bluetooth, camera, and geolocation browser APIs require secure contexts and user permission.
