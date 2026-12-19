#pragma once

// Change this to a unique password of at least 12 characters before enabling the AP.
#define SAFETRIX_AP_PASSWORD "replace-with-a-unique-12-character-password"

// Hostname only: do not include https:// or a trailing slash.
#define SAFETRIX_API_HOST "blind-glasses.vercel.app"

// Must match SAFETRIX_DEVICE_TOKEN on the server. Keep this file private.
#define SAFETRIX_DEVICE_TOKEN "replace-with-a-long-random-device-token"

// Optional MQTT over TLS. Leave the host empty to use the HTTPS Vercel relay only.
#define SAFETRIX_MQTT_HOST ""
#define SAFETRIX_MQTT_PORT 8883
#define SAFETRIX_MQTT_USERNAME ""
#define SAFETRIX_MQTT_PASSWORD ""
#define SAFETRIX_MQTT_TOPIC "safetrix/device"
// Paste the broker's trusted root CA certificate here when MQTT is enabled.
#define SAFETRIX_MQTT_ROOT_CA ""

