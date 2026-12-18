# SAFETRIX ESP32 firmware

This folder contains the Arduino sketch source. It is not a precompiled firmware binary.

## Compile and upload with Arduino CLI

Install Arduino CLI and the Espressif ESP32 board package:

```bash
arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core update-index
arduino-cli core install esp32:esp32
```

From this directory, compile and upload to the connected board:

```bash
arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=huge_app .
arduino-cli upload -p COM3 --fqbn esp32:esp32:esp32:PartitionScheme=huge_app .
```

Replace `COM3` with the board's serial port, such as `/dev/ttyUSB0` or `/dev/ttyACM0` on Linux.

In Arduino IDE, open `safetrix.ino`, select **ESP32 Dev Module**, set **Partition Scheme** to **Huge APP (3MB No OTA/1MB SPIFFS)**, choose the board's port, then click **Verify** and **Upload**.

## Wi-Fi setup

Copy `arduino_secrets.example.h` to `arduino_secrets.h` and fill in the Wi-Fi network. The private file is ignored by Git.

The firmware hosts a local status and command API at `http://safetrix-esp32.local` while connected to Wi-Fi. On the dashboard's Hardware page, connect to that URL; if mDNS does not work on your network, use the ESP32's IP address from your router.

For Vercel/remote Wi-Fi, set up Upstash Redis and configure `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `SAFETRIX_DEVICE_TOKEN`, and `SAFETRIX_WEB_TOKEN` in the Vercel project. Put the matching device token in `arduino_secrets.h`; enter the web token in the dashboard. The firmware uses HTTPS with the Google Trust Services Root R1 CA and queues remote commands while maintaining local obstacle alerts.

Public HTTPS pages may be blocked from directly fetching a local HTTP device by browser security restrictions. Use the remote relay for the hosted dashboard if that happens.

## Hardware and protocol

- HC-SR04 TRIG: GPIO 5
- HC-SR04 ECHO: GPIO 18 through a voltage divider
- Buzzer: GPIO 19 through an appropriate driver
- Serial baud rate: 115200
- BLE name: `SAFETRIX-ESP32`
- BLE service: `4fafc201-1fb5-459e-8fcc-c5c9c331914b`
- BLE characteristic: `beb5483e-36e1-4688-b7f5-ea07361b26a8`

The firmware reads the ultrasonic sensor and controls local buzzer alerts even when no browser is connected. Browser telemetry can be stopped without disabling local obstacle detection.

This experimental prototype is not a safety guarantee or a replacement for a white cane or other established mobility aid.
