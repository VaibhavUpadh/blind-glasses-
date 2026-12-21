# SAFETRIX ESP32 firmware

This folder contains the Arduino sketch source. It is not a precompiled firmware binary.

## Compile and upload with Arduino CLI

Install Arduino CLI and the Espressif ESP32 board package:

```bash
arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core update-index
arduino-cli core install esp32:esp32
arduino-cli lib install PubSubClient
```

From this directory, compile and upload to the connected board:

```bash
arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=huge_app .
arduino-cli upload -p PORT --fqbn esp32:esp32:esp32:PartitionScheme=huge_app .
```

Replace `PORT` with the actual serial port selected by your operating system; the VS Code upload task prompts for it and does not assume a COM port.

In Arduino IDE, open `safetrix.ino`, select **ESP32 Dev Module**, set **Partition Scheme** to **Huge APP (3MB No OTA/1MB SPIFFS)**, choose the board's port, then click **Verify** and **Upload**.

## Wi-Fi setup and provisioning

Copy `arduino_secrets.example.h` to `arduino_secrets.h` and set `SAFETRIX_AP_SSID` and `SAFETRIX_AP_PASSWORD`. The SSID defaults to `SAFETRIX`; AP passwords must be 8–63 characters. The private file is ignored by Git. Configure station SSID/password through the dashboard's Wi-Fi Setup page over BLE or through the local setup page; they are stored in ESP32 NVS rather than in source code.

### BLE provisioning from the dashboard

Open the USB Serial Monitor at 115200 baud after boot and note the temporary six-digit BLE pairing passkey. In the dashboard, open **Wi-Fi Setup**, connect to `SAFETRIX-ESP32`, and enter the passkey only in the operating system's Bluetooth pairing prompt if requested. Submit the network SSID/password on the page. The Wi-Fi write characteristic requires bonded BLE encryption with MITM authentication. The browser clears its input fields after the write and does not place the credentials in the dashboard log, browser storage, or cloud requests. The ESP32 stores them in NVS and sends connecting/connected/failed status and its station IP back through BLE. Repeat the form to switch networks.

The firmware creates the configured password-protected access point (default SSID `SAFETRIX`) and serves a responsive local dashboard at `http://192.168.4.1/`. The dashboard reads real distance data every 500 ms and works without internet. Join that AP from a phone/computer to open it. Wi-Fi credentials can be configured at `http://192.168.4.1/setup`; the form does not display the password after submission, and credentials are sent only to the ESP32 on the protected local AP, stored on-device, and never sent to SAFETRIX cloud services or printed to logs. When station mode connects, the device prints its assigned IP and serves status at `/api/network`, sensor data at `/api/status`, and commands at `/api/command`. `http://safetrix-esp32.local` is also advertised where mDNS works.

For the hosted dashboard's remote relay, configure Upstash Redis and the four relay environment variables documented in the root README. Put the matching device token in `arduino_secrets.h`; enter the web token in the Hardware page. Device telemetry/commands use authenticated HTTPS with certificate validation, and local buzzer alerts continue if the relay is offline.

### Optional MQTT over TLS/WSS

For MQTT, configure `SAFETRIX_MQTT_HOST`, username/password, topic and the broker's trusted root CA in the private firmware secrets header. The ESP32 publishes readings to the base topic over MQTT/TLS and subscribes to `<topic>/commands`. Configure the Hardware page with the broker's `wss://` URL, same base topic, and a browser credential with least-privilege subscribe access to telemetry and publish access to the command topic. The browser credential is kept in the current tab session. The broker must provide a secure WebSocket listener; the web UI never accepts an unencrypted `ws://` connection. MQTT broker credentials/CA are additional to the Vercel/Upstash relay and are not needed when using that HTTPS relay.

Public HTTPS pages may block requests to a private HTTP ESP32 address because of mixed-content/private-network restrictions. Open the device's setup page on the local network or run the dashboard in an appropriate local secure context for direct access. Otherwise use the authenticated HTTPS relay or MQTT over TLS/WSS.

## Hardware and protocol

- HC-SR04 TRIG: GPIO 5
- HC-SR04 ECHO: GPIO 18 through a voltage divider
- Buzzer: GPIO 19 through an appropriate driver
- Serial baud rate: 115200
- BLE name: `SAFETRIX-ESP32`
- BLE service: `4fafc201-1fb5-459e-8fcc-c5c9c331914b`
- BLE distance/read/notify/write characteristic: `beb5483e-36e1-4688-b7f5-ea07361b26a8`
- BLE writable command characteristic: `beb5483f-36e1-4688-b7f5-ea07361b26a8`
- BLE authenticated Wi-Fi provisioning characteristic: `beb54840-36e1-4688-b7f5-ea07361b26a8`
- BLE Wi-Fi status/read/notify characteristic: `beb54841-36e1-4688-b7f5-ea07361b26a8`

The firmware times each ultrasonic echo pulse directly with `pulseIn()` every 100 ms, uses a 25 ms echo timeout, and accepts readings from 2 to 400 cm. Local buzzer warning patterns continue even when no browser is connected. Browser telemetry can be stopped without disabling local obstacle detection. One dashboard transport is active at a time; switching transports disconnects the previous source before selecting the next.

## Hardware test checklist

The sketch was compiled with Arduino ESP32 core 4.0.0 and PubSubClient 2.8.0. This environment has no ESP32 board, ultrasonic sensor, BLE client, Wi-Fi AP, or MQTT broker attached, so these checks still need real-hardware verification:

- [ ] USB Serial: select the actual browser port, verify 115200 baud JSON readings, test every supported command, unplug/reconnect.
- [ ] BLE: scan/select SAFETRIX-ESP32, verify notifications, send commands through the writable characteristic, power-cycle and reconnect.
- [ ] BLE Wi-Fi provisioning: enter the boot passkey in the system prompt, set a network, verify connecting/connected/failed status and IP, then change networks; confirm credentials never appear in browser/serial logs.
- [ ] Station Wi-Fi: submit credentials through the setup AP; confirm no password is logged, station IP is printed, and `/api/network` reports connected.
- [ ] Setup AP: verify the configured SSID and local dashboard at `http://192.168.4.1/`; verify Wi-Fi configuration at `/setup`.
- [ ] Local Wi-Fi: verify `/api/status` readings and `/api/command` commands from a compatible local browser context.
- [ ] Hosted relay: verify Upstash and Vercel tokens, device online freshness, command delivery, and behavior when the internet drops.
- [ ] MQTT: verify broker CA validation, TLS connection, telemetry topic, WSS dashboard subscription, command topic ACL, and reconnect after network loss.
- [ ] Exclusive source: switch USB/BLE/Wi-Fi repeatedly and confirm only the selected source updates the shared dashboard.

This experimental prototype is not a safety guarantee or a replacement for a white cane or other established mobility aid.
