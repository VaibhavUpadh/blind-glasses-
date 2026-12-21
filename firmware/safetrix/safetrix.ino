#include <Arduino.h>
#include <BLE.h>
#include <DNSServer.h>
#include <ESPmDNS.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <WebServer.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <esp_system.h>
#include <string.h>

#if __has_include("arduino_secrets.h")
#include "arduino_secrets.h"
#endif

#ifndef SAFETRIX_API_HOST
#define SAFETRIX_API_HOST "blind-glasses.vercel.app"
#endif
#ifndef SAFETRIX_DEVICE_TOKEN
#define SAFETRIX_DEVICE_TOKEN ""
#endif
#ifndef SAFETRIX_AP_SSID
#define SAFETRIX_AP_SSID "SAFETRIX"
#endif
#ifndef SAFETRIX_AP_PASSWORD
#define SAFETRIX_AP_PASSWORD ""
#endif
#ifndef SAFETRIX_MQTT_HOST
#define SAFETRIX_MQTT_HOST ""
#endif
#ifndef SAFETRIX_MQTT_PORT
#define SAFETRIX_MQTT_PORT 8883
#endif
#ifndef SAFETRIX_MQTT_USERNAME
#define SAFETRIX_MQTT_USERNAME ""
#endif
#ifndef SAFETRIX_MQTT_PASSWORD
#define SAFETRIX_MQTT_PASSWORD ""
#endif
#ifndef SAFETRIX_MQTT_TOPIC
#define SAFETRIX_MQTT_TOPIC "safetrix/device"
#endif
#ifndef SAFETRIX_MQTT_ROOT_CA
#define SAFETRIX_MQTT_ROOT_CA ""
#endif

namespace {
constexpr char kBleServiceUuid[] = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
constexpr char kBleCharacteristicUuid[] = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
constexpr char kBleCommandCharacteristicUuid[] = "beb5483f-36e1-4688-b7f5-ea07361b26a8";
constexpr char kBleWifiProvisionCharacteristicUuid[] = "beb54840-36e1-4688-b7f5-ea07361b26a8";
constexpr char kBleWifiStatusCharacteristicUuid[] = "beb54841-36e1-4688-b7f5-ea07361b26a8";
constexpr uint8_t kTriggerPin = 5;
constexpr uint8_t kEchoPin = 18;
constexpr uint8_t kBuzzerPin = 19;
constexpr unsigned long kEchoTimeoutMicros = 30000;
constexpr unsigned long kSampleIntervalMs = 120;
constexpr unsigned long kCloudIntervalMs = 1500;
constexpr unsigned long kCommandPollIntervalMs = 1200;
constexpr unsigned long kWifiRetryIntervalMs = 10000;
constexpr unsigned long kWifiProvisionTimeoutMs = 30000;
constexpr unsigned long kMqttRetryIntervalMs = 15000;
constexpr float kWarningDistanceCm = 80.0f;
constexpr float kCriticalDistanceCm = 30.0f;
constexpr size_t kCommandBufferSize = 640;

volatile bool telemetryEnabled = true;
bool sensorAvailable = false;
bool buzzerOn = false;
float distanceCm = 0.0f;
unsigned long lastWifiRetryAt = 0;
volatile unsigned long buzzerTestUntil = 0;
char commandBuffer[kCommandBufferSize];
size_t commandLength = 0;
char bleCommandBuffer[kCommandBufferSize];
size_t bleCommandLength = 0;
char bleWifiProvisionBuffer[kCommandBufferSize];
size_t bleWifiProvisionLength = 0;
BLEServer bleServer;
BLECharacteristic bleCharacteristic;
BLECharacteristic bleCommandCharacteristic;
BLECharacteristic bleWifiProvisionCharacteristic;
BLECharacteristic bleWifiStatusCharacteristic;
bool bleClientConnected = false;
WebServer localWifiServer(80);
bool localWifiServerStarted = false;
bool stationConnectionAnnounced = false;
bool mdnsStarted = false;
DNSServer captiveDnsServer;
bool captiveDnsStarted = false;
Preferences wifiPreferences;
QueueHandle_t wifiProvisionQueue = nullptr;
WiFiClientSecure mqttTlsClient;
PubSubClient mqttClient(mqttTlsClient);
unsigned long lastMqttRetryAt = 0;
unsigned long lastMqttPublishAt = 0;
char activeWifiSsid[33] = "";
char activeWifiPassword[65] = "";
char accessPointName[24] = "";
bool accessPointStarted = false;
char latestReadingJson[128] = "{\"sensor\":\"no_echo\",\"buzzer\":\"off\"}";
portMUX_TYPE readingMux = portMUX_INITIALIZER_UNLOCKED;
SemaphoreHandle_t serialMutex = nullptr;
unsigned long wifiProvisionStartedAt = 0;
bool wifiProvisionPending = false;
bool wifiProvisionFailureReported = false;

struct WifiProvisionRequest {
  char ssid[33];
  char password[64];
};

struct SensorSampler {
  bool triggerStarted = false;
  bool waitingForEcho = false;
  bool echoStarted = false;
  unsigned long triggerAtMicros = 0;
  unsigned long echoStartedAtMicros = 0;
  unsigned long sampleStartedAtMicros = 0;
  unsigned long lastStartedAtMs = 0;
};
SensorSampler sensorSampler;

const char kGoogleTrustServicesRootR1[] PROGMEM = R"PEM(
-----BEGIN CERTIFICATE-----
MIIFVzCCAz+gAwIBAgINAgPlk28xsBNJiGuiFzANBgkqhkiG9w0BAQwFADBHMQsw
CQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEU
MBIGA1UEAxMLR1RTIFJvb3QgUjEwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAw
MDAwWjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZp
Y2VzIExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjEwggIiMA0GCSqGSIb3DQEBAQUA
A4ICDwAwggIKAoICAQC2EQKLHuOhd5s73L+UPreVp0A8of2C+X0yBoJx9vaMf/vo
27xqLpeXo4xL+Sv2sfnOhB2x+cWX3u+58qPpvBKJXqeqUqv4IyfLpLGcY9vXmX7w
Cl7raKb0xlpHDU0QM+NOsROjyBhsS+z8CZDfnWQpJSMHobTSPS5g4M/SCYe7zUjw
TcLCeoiKu7rPWRnWr4+wB7CeMfGCwcDfLqZtbBkOtdh+JhpFAz2weaSUKK0Pfybl
qAj+lug8aJRT7oM6iCsVlgmy4HqMLnXWnOunVmSPlk9orj2XwoSPwLxAwAtcvfaH
szVsrBhQf4TgTM2S0yDpM7xSma8ytSmzJSq0SPly4cpk9+aCEI3oncKKiPo4Zor8
Y/kB+Xj9e1x3+naH+uzfsQ55lVe0vSbv1gHR6xYKu44LtcXFilWr06zqkUspzBmk
MiVOKvFlRNACzqrOSbTqn3yDsEB750Orp2yjj32JgfpMpf/VjsPOS+C12LOORc92
wO1AK/1TD7Cn1TsNsYqiA94xrcx36m97PtbfkSIS5r762DL8EGMUUXLeXdYWk70p
aDPvOmbsB4om3xPXV2V4J95eSRQAogB/mqghtqmxlbCluQ0WEdrHbEg8QOB+DVrN
VjzRlwW5y0vtOUucxD/SVRNuJLDWcfr0wbrM7Rv1/oFB2ACYPTrIrnqYNxgFlQID
AQABo0IwQDAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4E
FgQU5K8rJnEaK0gnhS9SZizv8IkTcT4wDQYJKoZIhvcNAQEMBQADggIBAJ+qQibb
C5u+/x6Wki4+omVKapi6Ist9wTrYggoGxval3sBOh2Z5ofmmWJyq+bXmYOfg6LEe
QkEzCzc9zolwFcq1JKjPa7XSQCGYzyI0zzvFIoTgxQ6KfF2I5DUkzps+GlQebtuy
h6f88/qBVRRiClmpIgUxPoLW7ttXNLwzldMXG+gnoot7TiYaelpkttGsN/H9oPM4
7HLwEXWdyzRSjeZ2axfG34arJ45JK3VmgRAhpuo+9K4l/3wV3s6MJT/KYnAK9y8J
ZgfIPxz88NtFMN9iiMG1D53Dn0reWVlHxYciNuaCp+0KueIHoI17eko8cdLiA6Ef
MgfdG+RCzgwARWGAtQsgWSl4vflVy2PFPEz0tv/bal8xa5meLMFrUKTX5hgUvYU/
Z6tGn6D/Qqc6f1zLXbBwHSs09dR2CQzreExZBfMzQsNhFRAbd03OIozUhfJFfbdT
6u9AWpQKXCBfTkBdYiJ23//OYb2MI3jSNwLgjt7RETeJ9r/tSQdirpLsQBqvFAnZ
0E6yove+7u7Y/9waLd64NnHi/Hm3lCXRSHNboTXns5lndcEZOitHTtNCjv0xyBZm
2tIMPNuzjsmhDYAPexZ3FL//2wmUspO8IFgV6dtxQ/PeEMMA3KgqlbbC1j+Qa3bb
bP6MvPJwNQzcmRk13NfIRmPVNnGuV/u3gm3c
-----END CERTIFICATE-----
)PEM";

void sendSerialLine(const char *line) {
  if (serialMutex != nullptr) {
    xSemaphoreTake(serialMutex, portMAX_DELAY);
  }
  Serial.println(line);
  if (serialMutex != nullptr) {
    xSemaphoreGive(serialMutex);
  }
}

void notifyCharacteristicLine(BLECharacteristic &characteristic, const char *line) {
  if (!characteristic || !bleClientConnected) return;
  const size_t length = strlen(line);
  for (size_t offset = 0; offset < length; offset += 20) {
    const size_t chunkLength = min(static_cast<size_t>(20), length - offset);
    uint8_t chunk[20];
    memcpy(chunk, line + offset, chunkLength);
    characteristic.notify(chunk, chunkLength);
  }
  uint8_t newline = '\n';
  characteristic.notify(&newline, 1);
}

void notifyBleLine(const char *line) {
  notifyCharacteristicLine(bleCharacteristic, line);
}

void notifyWifiStatus(const char *status, const char *message, const char *ip = "") {
  char payload[192];
  if (ip[0] != '\0') {
    snprintf(payload, sizeof(payload),
        "{\"wifi\":{\"status\":\"%s\",\"ip\":\"%s\",\"message\":\"%s\"}}",
        status, ip, message);
  } else {
    snprintf(payload, sizeof(payload),
        "{\"wifi\":{\"status\":\"%s\",\"ip\":\"\",\"message\":\"%s\"}}",
        status, message);
  }
  bleWifiStatusCharacteristic.setValue(payload);
  notifyCharacteristicLine(bleWifiStatusCharacteristic, payload);
}

void sendAcknowledgement(const char *command, bool success, const char *message) {
  char acknowledgement[220];
  snprintf(
      acknowledgement,
      sizeof(acknowledgement),
      "{\"ack\":\"%s\",\"ok\":%s,\"message\":\"%s\"}",
      command,
      success ? "true" : "false",
      message);
  sendSerialLine(acknowledgement);
  notifyBleLine(acknowledgement);
}

bool commandMatches(const char *line, const char *command) {
  char expected[64];
  snprintf(expected, sizeof(expected), "\"command\":\"%s\"", command);
  return strstr(line, expected) != nullptr;
}

void skipJsonWhitespace(const char *&cursor) {
  while (*cursor == ' ' || *cursor == '\t' || *cursor == '\r' || *cursor == '\n') cursor++;
}

bool parseJsonString(const char *&cursor, char *output, size_t capacity) {
  if (*cursor != '"') return false;
  cursor++;
  size_t length = 0;
  while (*cursor != '\0') {
    char value = *cursor++;
    if (value == '"') {
      output[length] = '\0';
      return true;
    }
    if (value == '\\') {
      const char escaped = *cursor++;
      switch (escaped) {
        case '"': value = '"'; break;
        case '\\': value = '\\'; break;
        case '/': value = '/'; break;
        case 'b': value = '\b'; break;
        case 'f': value = '\f'; break;
        case 'n': value = '\n'; break;
        case 'r': value = '\r'; break;
        case 't': value = '\t'; break;
        default: return false;
      }
    }
    if (static_cast<uint8_t>(value) < 0x20 || length + 1 >= capacity) return false;
    output[length++] = value;
  }
  return false;
}

bool readJsonStringField(const char *json, const char *field, char *output, size_t capacity) {
  const char *cursor = json;
  skipJsonWhitespace(cursor);
  if (*cursor++ != '{') return false;

  while (*cursor != '\0') {
    skipJsonWhitespace(cursor);
    if (*cursor == '}') return false;
    char key[24];
    if (!parseJsonString(cursor, key, sizeof(key))) return false;
    skipJsonWhitespace(cursor);
    if (*cursor++ != ':') return false;
    skipJsonWhitespace(cursor);

    char ignored[kCommandBufferSize];
    char *value = strcmp(key, field) == 0 ? output : ignored;
    const size_t valueCapacity = strcmp(key, field) == 0 ? capacity : sizeof(ignored);
    if (!parseJsonString(cursor, value, valueCapacity)) return false;
    if (strcmp(key, field) == 0) return true;

    skipJsonWhitespace(cursor);
    if (*cursor == '}') return false;
    if (*cursor++ != ',') return false;
  }
  return false;
}

bool containsWifiControlCharacter(const char *value) {
  for (const unsigned char *cursor = reinterpret_cast<const unsigned char *>(value); *cursor != '\0'; cursor++) {
    if (*cursor < 0x20 || *cursor == 0x7f) return true;
  }
  return false;
}

void queueWifiProvisioning(const char *json) {
  char command[24] = "";
  WifiProvisionRequest request = {};
  const bool validMessage =
      readJsonStringField(json, "command", command, sizeof(command)) &&
      strcmp(command, "WIFI_CONFIG") == 0 &&
      readJsonStringField(json, "ssid", request.ssid, sizeof(request.ssid)) &&
      readJsonStringField(json, "password", request.password, sizeof(request.password));
  const size_t ssidLength = strlen(request.ssid);
  const size_t passwordLength = strlen(request.password);
  if (!validMessage || ssidLength == 0 || ssidLength > 32 ||
      passwordLength < 8 || passwordLength > 63 ||
      containsWifiControlCharacter(request.ssid) ||
      containsWifiControlCharacter(request.password)) {
    notifyWifiStatus("failed", "Check the network name and password, then try again.");
    memset(&request, 0, sizeof(request));
    return;
  }
  if (wifiProvisionQueue == nullptr || xQueueOverwrite(wifiProvisionQueue, &request) != pdTRUE) {
    notifyWifiStatus("failed", "Wi-Fi setup is unavailable. Restart the ESP32 and try again.");
    memset(&request, 0, sizeof(request));
    return;
  }
  notifyWifiStatus("connecting", "Wi-Fi settings received. Connecting to the network.");
  memset(&request, 0, sizeof(request));
  memset(command, 0, sizeof(command));
}

void processCommand(const char *line) {
  if (commandMatches(line, "START_MONITORING")) {
    telemetryEnabled = true;
    sendAcknowledgement("START_MONITORING", true, "telemetry enabled; local alerts remain active");
  } else if (commandMatches(line, "STOP_MONITORING")) {
    telemetryEnabled = false;
    sendAcknowledgement("STOP_MONITORING", true, "telemetry stopped; local alerts remain active");
  } else if (commandMatches(line, "BUZZER_TEST")) {
    buzzerTestUntil = millis() + 300;
    sendAcknowledgement("BUZZER_TEST", true, "buzzer test started");
  } else if (commandMatches(line, "BUZZER_OFF")) {
    buzzerTestUntil = 0;
    sendAcknowledgement("BUZZER_OFF", true, "manual test stopped; local obstacle alerts remain active");
  } else {
    sendAcknowledgement("UNKNOWN", false, "unsupported command");
  }
}

void onBleWrite(BLECharacteristic &characteristic, const BLEConnInfo &) {
  const String value = characteristic.getStringValue();
  for (size_t i = 0; i < value.length(); i++) {
    const char incoming = value[i];
    if (incoming == '\r') continue;
    if (incoming == '\n') {
      bleCommandBuffer[bleCommandLength] = '\0';
      if (bleCommandLength > 0) processCommand(bleCommandBuffer);
      memset(bleCommandBuffer, 0, sizeof(bleCommandBuffer));
      bleCommandLength = 0;
    } else if (bleCommandLength < sizeof(bleCommandBuffer) - 1) {
      bleCommandBuffer[bleCommandLength++] = incoming;
    } else {
      bleCommandLength = 0;
      sendAcknowledgement("UNKNOWN", false, "command line too long");
    }
  }
}

void onBleWifiProvisionWrite(BLECharacteristic &characteristic, const BLEConnInfo &) {
  const String value = characteristic.getStringValue();
  for (size_t i = 0; i < value.length(); i++) {
    const char incoming = value[i];
    if (incoming == '\r') continue;
    if (incoming == '\n') {
      bleWifiProvisionBuffer[bleWifiProvisionLength] = '\0';
      if (bleWifiProvisionLength > 0) queueWifiProvisioning(bleWifiProvisionBuffer);
      memset(bleWifiProvisionBuffer, 0, sizeof(bleWifiProvisionBuffer));
      bleWifiProvisionLength = 0;
    } else if (bleWifiProvisionLength < sizeof(bleWifiProvisionBuffer) - 1) {
      bleWifiProvisionBuffer[bleWifiProvisionLength++] = incoming;
    } else {
      memset(bleWifiProvisionBuffer, 0, sizeof(bleWifiProvisionBuffer));
      bleWifiProvisionLength = 0;
      notifyWifiStatus("failed", "Wi-Fi setup message is too long.");
    }
  }
}

void onBleClientConnect(BLEServer &, const BLEConnInfo &) {
  bleClientConnected = true;
}

void onBleClientDisconnect(BLEServer &server, const BLEConnInfo &, uint8_t) {
  bleClientConnected = false;
  server.startAdvertising();
}

void readCommands() {
  while (Serial.available() > 0) {
    const char incoming = static_cast<char>(Serial.read());
    if (incoming == '\r') {
      continue;
    }
    if (incoming == '\n') {
      commandBuffer[commandLength] = '\0';
      if (commandLength > 0) {
        processCommand(commandBuffer);
      }
      commandLength = 0;
    } else if (commandLength < sizeof(commandBuffer) - 1) {
      commandBuffer[commandLength++] = incoming;
    } else {
      commandLength = 0;
      sendAcknowledgement("UNKNOWN", false, "command line too long");
    }
  }
}

bool serviceDistanceSampler(unsigned long now) {
  const unsigned long nowMicros = micros();
  if (!sensorSampler.triggerStarted && !sensorSampler.waitingForEcho &&
      now - sensorSampler.lastStartedAtMs >= kSampleIntervalMs) {
    sensorSampler.lastStartedAtMs = now;
    digitalWrite(kTriggerPin, LOW);
    delayMicroseconds(2);
    digitalWrite(kTriggerPin, HIGH);
    sensorSampler.triggerAtMicros = micros();
    sensorSampler.triggerStarted = true;
  }

  if (sensorSampler.triggerStarted && micros() - sensorSampler.triggerAtMicros >= 10) {
    digitalWrite(kTriggerPin, LOW);
    sensorSampler.triggerStarted = false;
    sensorSampler.waitingForEcho = true;
    sensorSampler.echoStarted = false;
    sensorSampler.sampleStartedAtMicros = micros();
  }

  if (!sensorSampler.waitingForEcho) return false;
  const bool echoHigh = digitalRead(kEchoPin) == HIGH;
  if (echoHigh && !sensorSampler.echoStarted) {
    sensorSampler.echoStarted = true;
    sensorSampler.echoStartedAtMicros = micros();
  } else if (!echoHigh && sensorSampler.echoStarted) {
    const unsigned long duration = micros() - sensorSampler.echoStartedAtMicros;
    sensorAvailable = duration > 0 && duration <= kEchoTimeoutMicros;
    if (sensorAvailable) distanceCm = duration * 0.0343f / 2.0f;
    sensorSampler.waitingForEcho = false;
    sensorSampler.echoStarted = false;
    return true;
  }

  if (micros() - sensorSampler.sampleStartedAtMicros > kEchoTimeoutMicros) {
    sensorAvailable = false;
    sensorSampler.waitingForEcho = false;
    sensorSampler.echoStarted = false;
    return true;
  }
  return false;
}

bool localBuzzerDemand(unsigned long now) {
  if (static_cast<long>(buzzerTestUntil - now) > 0) {
    return true;
  }
  if (!sensorAvailable || distanceCm > kWarningDistanceCm) {
    return false;
  }
  if (distanceCm <= kCriticalDistanceCm) {
    return now % 250 < 130;
  }
  return now % 800 < 180;
}

void publishReading() {
  char reading[128];
  if (!sensorAvailable) {
    snprintf(reading, sizeof(reading), "{\"sensor\":\"no_echo\",\"buzzer\":\"%s\"}", buzzerOn ? "on" : "off");
  } else {
    snprintf(
        reading,
        sizeof(reading),
        "{\"distance_cm\":%.1f,\"sensor\":\"ok\",\"buzzer\":\"%s\"}",
        distanceCm,
        buzzerOn ? "on" : "off");
  }
  portENTER_CRITICAL(&readingMux);
  snprintf(latestReadingJson, sizeof(latestReadingJson), "%s", reading);
  portEXIT_CRITICAL(&readingMux);
  bleCharacteristic.setValue(reading);
  if (telemetryEnabled) {
    sendSerialLine(reading);
    notifyBleLine(reading);
  }
}

void addLocalCorsHeaders() {
  localWifiServer.sendHeader("Access-Control-Allow-Origin", "*");
  localWifiServer.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  localWifiServer.sendHeader("Access-Control-Allow-Headers", "Content-Type");
  localWifiServer.sendHeader("Access-Control-Allow-Private-Network", "true");
  localWifiServer.sendHeader("Cache-Control", "no-store");
}

void handleLocalOptions() {
  addLocalCorsHeaders();
  localWifiServer.send(204);
}

void handleLocalStatus() {
  char reading[sizeof(latestReadingJson)];
  portENTER_CRITICAL(&readingMux);
  snprintf(reading, sizeof(reading), "%s", latestReadingJson);
  portEXIT_CRITICAL(&readingMux);
  addLocalCorsHeaders();
  localWifiServer.send(200, "application/json", reading);
}

void handleLocalDashboardPage() {
  static const char page[] PROGMEM = R"DASH(
<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#090b10">
<title>SAFETRIX - Device Dashboard</title><style>
:root{color-scheme:dark;--background:#090b10;--panel:#11151d;--line:#242b38;--muted:#98a2b3;--text:#f4f7fb;--cyan:#55d7d1;--blue:#5d82ff;--red:#ff5c72;--amber:#ff9f43;--caution:#f6c768}
*{box-sizing:border-box}html,body{min-height:100%;margin:0}body{background:var(--background);color:var(--text);font:15px Arial,Helvetica,sans-serif}button{font:inherit;cursor:pointer}button:focus-visible,a:focus-visible{outline:3px solid #78aaff;outline-offset:3px}
.app-shell{min-height:100vh;display:grid;grid-template-columns:220px minmax(0,1fr)}
.sidebar{position:sticky;top:0;height:100vh;display:flex;flex-direction:column;border-right:1px solid var(--line);background:#0d1016;padding:22px 14px 18px}
.brand{display:flex;align-items:center;gap:11px;padding:0 8px 28px}.brand-mark{width:40px;height:40px;display:grid;place-items:center;border-radius:12px;color:#071416;background:linear-gradient(135deg,#72e8df,#5e9cff);font-size:20px;font-weight:900;box-shadow:0 8px 24px #55d7d11f}
.brand strong{display:block;letter-spacing:.11em;font-size:15px}.brand span{display:block;margin-top:3px;color:var(--muted);font-size:9px;letter-spacing:.16em}
.sidebar nav{display:flex;flex-direction:column;gap:5px}.nav-item{height:44px;display:flex;align-items:center;gap:12px;padding:0 12px;border-radius:10px;color:#9da7b8;text-decoration:none;font-size:12px}.nav-item:hover{background:#141923;color:#fff}.nav-item.active{border-left:2px solid var(--cyan);background:linear-gradient(90deg,#55d7d126,#5d82ff14);color:#78e1dc}
.prototype-note{display:flex;gap:9px;margin-top:auto;padding:12px 10px;border:1px solid #242a36;border-radius:10px;color:#8f99aa;font-size:10px;line-height:1.4}.prototype-note strong{display:block;margin-bottom:3px;color:#c7ced9;font-size:11px}
.main-content{width:100%;max-width:1380px;margin:0 auto;padding:26px 32px 40px}.topbar{display:flex;justify-content:space-between;align-items:center;gap:14px;margin-bottom:22px}
.eyebrow{margin:0 0 5px;color:#7f8999;font-size:10px;letter-spacing:.16em;font-weight:800}.topbar h1{margin:0;font-size:28px;letter-spacing:-.03em}
.connection-pill{min-height:44px;display:flex;align-items:center;gap:8px;padding:0 14px;border:1px solid #303846;border-radius:12px;background:#171c25;color:#dce2ea;font-size:11px}
.connection-pill.connected{border-color:#55d7d173;color:#7ee8e2}.connection-pill.disconnected{border-color:#ff5c7273;color:#ffc1ca}
.alert-banner{display:none;align-items:center;gap:9px;margin-bottom:16px;padding:12px 14px;border:1px solid #ff5c7259;border-radius:10px;background:#ff5c7214;color:#ffc1ca;font-size:12px}.alert-banner.visible{display:flex}
.dashboard-grid{display:grid;grid-template-columns:minmax(380px,1.25fr) minmax(300px,.75fr);gap:16px}
.panel{min-width:0;border:1px solid var(--line);border-radius:16px;background:linear-gradient(145deg,#131821fa,#0e121afa);box-shadow:0 16px 40px #0002}
.distance-panel,.hardware-panel,.quick-panel,.activity-panel{min-height:278px;padding:20px}.panel-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.panel-heading h2{margin:0;font-size:16px}
.sensor-badge{padding:6px 8px;border-radius:7px;background:#242a35;color:#9ea7b5;font-size:9px;letter-spacing:.08em}.sensor-badge.ok{background:#55d7d11f;color:#79dfd9}
.distance-layout{height:190px;display:flex;align-items:center;justify-content:center;gap:36px}
.distance-ring{--distance-color:#8892a6;--signal:0deg;position:relative;width:142px;height:142px;flex:0 0 auto;display:grid;place-items:center;border-radius:50%;background:conic-gradient(var(--distance-color) var(--signal),#242b38 0)}
.distance-ring:after{position:absolute;inset:7px;border-radius:50%;background:#11151d;content:""}
.distance-inner{z-index:1;width:112px;height:112px;display:flex;align-items:baseline;justify-content:center;padding-top:39px;border:1px solid #293140;border-radius:50%;background:#10141c}
.distance-inner strong{font-size:42px;line-height:1;letter-spacing:-.05em}.distance-inner span{margin-left:5px;color:#9aa3b2;font-size:13px}
.distance-status{display:flex;align-items:flex-start;gap:9px;min-width:155px}.status-dot{width:8px;height:8px;flex:0 0 auto;margin-top:4px;border-radius:50%;box-shadow:0 0 12px currentColor}
.distance-status strong{font-size:12px;letter-spacing:.08em}.distance-status p{margin:5px 0 0;color:#8993a3;font-size:12px;line-height:1.45}
.threshold-track{height:5px;display:grid;grid-template-columns:30fr 50fr 70fr 50fr;gap:3px}.threshold{border-radius:3px}.critical{background:var(--red)}.warning{background:var(--amber)}.caution{background:var(--caution)}.safe{background:#32d6d0}
.threshold-labels{display:flex;justify-content:space-between;margin-top:6px;color:#717b8b;font-size:9px}
.status-list{margin:16px 0 12px}.status-row{min-height:42px;display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid #202631;color:#bbc3cf;font-size:12px}.status-row strong{color:#8d96a5;font-size:11px;text-align:right}.status-row strong.text-active{color:#70dcd6}
.primary-action{width:100%;min-height:46px;display:flex;align-items:center;gap:9px;padding:0 12px;border:0;border-radius:10px;background:linear-gradient(90deg,#5f86cf,#5e68bb);color:#fff;font-size:12px}.primary-action span:last-child{margin-left:auto}
.quick-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:16px}.quick-grid button{min-height:54px;display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid #252c38;border-radius:10px;background:#171c25;color:#cbd2dc;text-align:left;font-size:11px}.quick-grid button:hover{border-color:#4c5a70;background:#1b222d}
.empty-state{height:210px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#7f8999;font-size:12px;text-align:center}.activity-state{color:#aeb8c6;line-height:1.55}.activity-state strong{display:block;margin-bottom:7px;color:#79dfd9;font-size:12px}
.notice{min-height:18px;margin:10px 0 0;color:#9aa4b4;font-size:10px;line-height:1.5}.notice.error{color:#ffc1ca}.browser-note{margin-top:12px;color:#9ca5b4;font-size:11px}
.bottom-nav{display:none}
@media(max-width:900px){.app-shell{display:block;padding-bottom:68px}.sidebar{display:none}.main-content{padding:18px 14px 24px}.topbar h1{font-size:22px}.dashboard-grid{grid-template-columns:1fr}.distance-panel,.hardware-panel,.quick-panel,.activity-panel{min-height:auto}.distance-layout{gap:20px}.bottom-nav{position:fixed;z-index:20;right:0;bottom:0;left:0;height:64px;display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid var(--line);background:#0c0f15f5;backdrop-filter:blur(14px)}.bottom-nav a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:#7f8999;text-decoration:none;font-size:9px}.bottom-nav a.active{color:#75ddd7}}
@media(max-width:430px){.distance-layout{justify-content:space-around;gap:12px}.distance-ring{width:126px;height:126px}.distance-inner{width:98px;height:98px;padding-top:34px}.distance-inner strong{font-size:36px}.distance-status{min-width:130px}}
</style></head><body><div class="app-shell">
<aside class="sidebar"><div class="brand"><div class="brand-mark" aria-hidden="true">S</div><div><strong>SAFETRIX</strong><span>SMART GLASSES</span></div></div>
<nav aria-label="Dashboard navigation"><a class="nav-item active" href="#dashboard">Dashboard</a><a class="nav-item" href="#hardware">Hardware</a><a class="nav-item" href="#controls">Quick controls</a><a class="nav-item" href="/setup">Wi-Fi Setup</a></nav>
<div class="prototype-note"><span>!</span><div><strong>Experimental prototype</strong>Not a mobility safety guarantee</div></div></aside>
<main class="main-content" id="dashboard"><header class="topbar"><div><p class="eyebrow">CONTROL CENTRE</p><h1>Dashboard</h1></div><div class="connection-pill connected" id="connectionPill"><span aria-hidden="true">●</span><span id="connectionLabel">Local Wi-Fi Connected</span></div></header>
<div class="alert-banner" id="alert" role="alert">ESP32 is unreachable. Stay connected to SAFETRIX Wi-Fi and reload.</div>
<section class="dashboard-grid" aria-label="SAFETRIX dashboard">
<article class="panel distance-panel"><div class="panel-heading"><div><p class="eyebrow">FORWARD OBSTACLE</p><h2>Live distance</h2></div><span class="sensor-badge" id="sensorBadge">CONNECTING</span></div>
<div class="distance-layout"><div class="distance-ring" id="ring"><div class="distance-inner"><strong id="distance">--</strong><span>cm</span></div></div>
<div class="distance-status"><span class="status-dot" id="dot"></span><div><strong id="sensorState">WAITING FOR SENSOR</strong><p id="deviceStatus">Reading the real ultrasonic sensor...</p></div></div></div>
<div class="threshold-track" aria-label="Distance thresholds"><span class="threshold critical"></span><span class="threshold warning"></span><span class="threshold caution"></span><span class="threshold safe"></span></div>
<div class="threshold-labels"><span>0 cm</span><span>30 cm</span><span>80 cm</span><span>150+ cm</span></div></article>
<article class="panel hardware-panel" id="hardware"><div class="panel-heading"><div><p class="eyebrow">HARDWARE</p><h2>ESP32 status</h2></div><span aria-hidden="true">ESP32</span></div>
<div class="status-list"><div class="status-row"><span>Wi-Fi connection</span><strong class="text-active" id="wifiStatus">Local connected</strong></div>
<div class="status-row"><span>Active source</span><strong class="text-active">Local Wi-Fi</strong></div>
<div class="status-row"><span>Sensor</span><strong id="sensorAvailability">Waiting</strong></div>
<div class="status-row"><span>Update rate</span><strong>500 ms</strong></div>
<div class="status-row"><span>Last reading</span><strong id="lastUpdate">--</strong></div></div>
<button class="primary-action" id="refreshButton"><span>Refresh reading</span><span aria-hidden="true">&gt;</span></button></article>
<article class="panel quick-panel" id="controls"><div class="panel-heading"><div><p class="eyebrow">QUICK CONTROLS</p><h2>Hardware actions</h2></div></div>
<div class="quick-grid"><button id="buzzerTest"><span aria-hidden="true">!</span><span>Test buzzer</span></button><button id="buzzerOff"><span aria-hidden="true">OFF</span><span>Stop test</span></button></div>
<p class="notice" id="message" role="status">Commands are sent directly to the ESP32.</p></article>
<article class="panel activity-panel"><div class="panel-heading"><div><p class="eyebrow">DEVICE CONNECTION</p><h2>Local dashboard</h2></div></div>
<div class="empty-state"><div class="activity-state"><strong>ESP32 direct connection</strong>This page is served by the device. It works without Vercel or internet access.</div></div></article>
</section><p class="browser-note">Experimental assistive technology. Do not rely on this prototype as your only mobility aid.</p>
</main></div>
<nav class="bottom-nav" aria-label="Quick navigation"><a class="active" href="#dashboard">Dashboard</a><a href="#hardware">Status</a><a href="#controls">Controls</a><a href="/setup">Wi-Fi setup</a></nav>
<script>
const $=id=>document.getElementById(id),ring=$("ring"),alertBox=$("alert");
function setConnected(connected){$("connectionPill").classList.toggle("connected",connected);$("connectionPill").classList.toggle("disconnected",!connected);$("connectionLabel").textContent=connected?"Local Wi-Fi Connected":"ESP32 Disconnected";$("wifiStatus").textContent=connected?"Local connected":"Disconnected";$("wifiStatus").classList.toggle("text-active",connected);$("sensorBadge").textContent=connected?"ESP32 ACTIVE":"NOT CONNECTED";$("sensorBadge").classList.toggle("ok",connected);alertBox.classList.toggle("visible",!connected)}
async function update(){
 try{
  const response=await fetch("/distance",{cache:"no-store"});
  if(!response.ok)throw new Error("ESP32 returned HTTP "+response.status);
  const data=await response.json();setConnected(true);
  const distance=typeof data.distance==="number"&&Number.isFinite(data.distance)&&data.distance>=0?data.distance:null;
  const available=distance!==null;
  const state=available?(distance<=30?["CRITICAL","#ff5c72"]:distance<80?["WARNING","#ff9f43"]:distance<=150?["CAUTION","#f6c768"]:["SAFE MONITORING","#32d6d0"]):["SENSOR UNAVAILABLE","#8892a6"];
  $("distance").textContent=available?distance.toFixed(distance%1===0?0:1):"--";
  $("sensorState").textContent=state[0];$("sensorState").style.color=state[1];
  $("deviceStatus").textContent=typeof data.status==="string"?data.status:(available?"Reading received":"No valid sensor reading");
  $("sensorAvailability").textContent=available?"Available":"Unavailable";$("sensorAvailability").classList.toggle("text-active",available);
  $("lastUpdate").textContent=new Date().toLocaleTimeString();
  ring.style.setProperty("--distance-color",state[1]);ring.style.setProperty("--signal",available?Math.max(4,Math.min(100,distance/200*100))*3.6+"deg":"0deg");
  $("dot").style.background=state[1];$("dot").style.color=state[1];
 }catch(error){
  setConnected(false);$("distance").textContent="--";$("sensorState").textContent="DEVICE UNREACHABLE";$("sensorState").style.color="#ff5c72";
  $("deviceStatus").textContent=error instanceof Error?error.message:"Could not read the ESP32.";
  $("sensorAvailability").textContent="Unavailable";$("sensorAvailability").classList.remove("text-active");
  ring.style.setProperty("--distance-color","#ff5c72");ring.style.setProperty("--signal","0deg");$("dot").style.background="#ff5c72";$("dot").style.color="#ff5c72";
 }
}
async function command(name){
 const message=$("message");message.classList.remove("error");message.textContent="Sending command...";
 try{const response=await fetch("/api/command",{method:"POST",headers:{"Content-Type":"text/plain"},body:name});
  if(!response.ok){const data=await response.json();throw new Error(data.error||"Command failed.");}
  message.textContent=name==="BUZZER_TEST"?"Buzzer test started.":"Buzzer test stopped.";
 }catch(error){message.textContent=error instanceof Error?error.message:"Could not send command.";message.classList.add("error");}
}
$("refreshButton").addEventListener("click",()=>void update());$("buzzerTest").addEventListener("click",()=>void command("BUZZER_TEST"));$("buzzerOff").addEventListener("click",()=>void command("BUZZER_OFF"));
async function poll(){await update();window.setTimeout(poll,500)}void poll();
</script></body></html>
)DASH";
  addLocalCorsHeaders();
  localWifiServer.send_P(200, "text/html; charset=utf-8", page);
}

void handleWifiSetupPage() {
  static const char page[] PROGMEM = R"HTML(
<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SAFETRIX Wi-Fi setup</title><style>
body{font:16px system-ui;max-width:34rem;margin:2rem auto;padding:0 1rem;background:#10151d;color:#eef}
label,input,button{display:block;width:100%;box-sizing:border-box;margin:.7rem 0}
input,button{padding:.8rem;border-radius:.5rem;border:1px solid #536070}
button{background:#386b82;color:white;font-weight:700}p{line-height:1.5}
</style><h1>SAFETRIX Wi-Fi setup</h1>
<p>Enter your home Wi-Fi or phone hotspot details. These are sent only to this ESP32 over this password-protected local access point and saved on the device. They are not sent to SAFETRIX cloud services.</p>
<form id="setup"><label>Wi-Fi name (SSID)<input name="ssid" maxlength="32" autocomplete="off" required></label>
<label>Wi-Fi password<input name="password" type="password" maxlength="63" autocomplete="new-password" required></label>
<button>Save and connect</button></form><p id="result" role="status"></p>
<script>
document.querySelector("#setup").addEventListener("submit",async e=>{e.preventDefault();
const result=document.querySelector("#result");result.textContent="Saving…";
try{const response=await fetch("/api/configure",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(new FormData(e.target))});
const data=await response.json();if(!response.ok)throw new Error(data.error||"Could not save settings.");
e.target.reset();result.textContent="Saved on the ESP32. It is attempting to connect to the Wi-Fi network. The setup hotspot remains available."; }
catch(error){result.textContent=error.message;}});</script></html>
)HTML";
  addLocalCorsHeaders();
  localWifiServer.send_P(200, "text/html; charset=utf-8", page);
}

bool persistWifiCredentials(const char *ssid, const char *password) {
  if (!wifiPreferences.begin("safetrix", false)) return false;
  const size_t storedSsidLength = wifiPreferences.putString("ssid", ssid);
  const size_t storedPasswordLength = wifiPreferences.putString("password", password);
  wifiPreferences.end();
  return storedSsidLength == strlen(ssid) && storedPasswordLength == strlen(password);
}

void beginWifiConnection(const char *ssid, const char *password) {
  strlcpy(activeWifiSsid, ssid, sizeof(activeWifiSsid));
  strlcpy(activeWifiPassword, password, sizeof(activeWifiPassword));
  wifiProvisionStartedAt = millis();
  wifiProvisionPending = true;
  wifiProvisionFailureReported = false;
  WiFi.disconnect(false, false);
  WiFi.begin(activeWifiSsid, activeWifiPassword);
  lastWifiRetryAt = millis();
  notifyWifiStatus("connecting", "Wi-Fi settings received. Connecting to the network.");
}

void applyPendingWifiConfiguration() {
  if (wifiProvisionQueue == nullptr) return;
  WifiProvisionRequest request = {};
  if (xQueueReceive(wifiProvisionQueue, &request, 0) != pdTRUE) return;
  if (!persistWifiCredentials(request.ssid, request.password)) {
    notifyWifiStatus("failed", "Could not save Wi-Fi settings on the ESP32.");
    memset(&request, 0, sizeof(request));
    return;
  }
  beginWifiConnection(request.ssid, request.password);
  memset(&request, 0, sizeof(request));
}

void handleWifiConfiguration() {
  const String ssid = localWifiServer.arg("ssid");
  const String password = localWifiServer.arg("password");
  if (ssid.length() == 0 || ssid.length() > 32 || password.length() < 8 || password.length() > 63) {
    addLocalCorsHeaders();
    localWifiServer.send(400, "application/json", "{\"error\":\"Enter a Wi-Fi name and a password between 8 and 63 characters.\"}");
    return;
  }
  if (!persistWifiCredentials(ssid.c_str(), password.c_str())) {
    addLocalCorsHeaders();
    localWifiServer.send(500, "application/json", "{\"error\":\"Could not save Wi-Fi settings on the ESP32.\"}");
    return;
  }
  beginWifiConnection(ssid.c_str(), password.c_str());
  addLocalCorsHeaders();
  localWifiServer.send(200, "application/json", "{\"ok\":true}");
}

void handleWifiNetworkStatus() {
  const bool stationConnected = WiFi.status() == WL_CONNECTED;
  char payload[256];
  snprintf(
      payload,
      sizeof(payload),
      "{\"station_connected\":%s,\"ip\":\"%s\",\"access_point\":\"%s\",\"reading\":%s}",
      stationConnected ? "true" : "false",
      stationConnected ? WiFi.localIP().toString().c_str() : "",
      accessPointStarted ? accessPointName : "",
      latestReadingJson);
  addLocalCorsHeaders();
  localWifiServer.send(200, "application/json", payload);
}

void handleLocalDistance() {
  char payload[160];
  if (!sensorAvailable) {
    snprintf(payload, sizeof(payload), "{\"distance\":null,\"status\":\"Sensor unavailable\"}");
  } else {
    snprintf(
        payload,
        sizeof(payload),
        "{\"distance\":%.1f,\"status\":\"%s\"}",
        distanceCm,
        distanceCm <= kWarningDistanceCm ? "Obstacle detected" : "No obstacle");
  }
  addLocalCorsHeaders();
  localWifiServer.send(200, "application/json", payload);
}

void handleLocalCommand() {
  const String body = localWifiServer.arg("plain");
  if (body.length() >= sizeof(commandBuffer)) {
    addLocalCorsHeaders();
    localWifiServer.send(413, "application/json", "{\"error\":\"Command is too long.\"}");
    return;
  }
  char line[sizeof(commandBuffer)];
  body.toCharArray(line, sizeof(line));
  const bool supported =
      commandMatches(line, "START_MONITORING") ||
      commandMatches(line, "STOP_MONITORING") ||
      commandMatches(line, "BUZZER_TEST") ||
      commandMatches(line, "BUZZER_OFF");
  if (!supported) {
    addLocalCorsHeaders();
    localWifiServer.send(400, "application/json", "{\"error\":\"Unsupported command.\"}");
    return;
  }
  processCommand(line);
  addLocalCorsHeaders();
  localWifiServer.send(200, "application/json", "{\"ok\":true}");
}

void startLocalWifiServer() {
  localWifiServer.on("/", HTTP_GET, handleLocalDashboardPage);
  localWifiServer.on("/setup", HTTP_GET, handleWifiSetupPage);
  localWifiServer.on("/distance", HTTP_GET, handleLocalDistance);
  localWifiServer.on("/distance", HTTP_OPTIONS, handleLocalOptions);
  localWifiServer.on("/api/status", HTTP_GET, handleLocalStatus);
  localWifiServer.on("/api/status", HTTP_OPTIONS, handleLocalOptions);
  localWifiServer.on("/api/network", HTTP_GET, handleWifiNetworkStatus);
  localWifiServer.on("/api/configure", HTTP_POST, handleWifiConfiguration);
  localWifiServer.on("/api/configure", HTTP_OPTIONS, handleLocalOptions);
  localWifiServer.on("/api/command", HTTP_POST, handleLocalCommand);
  localWifiServer.on("/api/command", HTTP_OPTIONS, handleLocalOptions);
  localWifiServer.begin();
  localWifiServerStarted = true;
}

void startWifiAccessPoint() {
  if (accessPointStarted) return;
  const size_t ssidLength = strlen(SAFETRIX_AP_SSID);
  const size_t passwordLength = strlen(SAFETRIX_AP_PASSWORD);
  if (ssidLength == 0 || ssidLength > 32 || passwordLength < 8 || passwordLength > 63) {
    sendSerialLine("Wi-Fi setup AP disabled: configure a valid SAFETRIX_AP_SSID and an 8-63 character SAFETRIX_AP_PASSWORD.");
    return;
  }
  strlcpy(accessPointName, SAFETRIX_AP_SSID, sizeof(accessPointName));
  WiFi.mode(WIFI_AP_STA);
  const IPAddress apAddress(192, 168, 4, 1);
  WiFi.softAPConfig(apAddress, apAddress, IPAddress(255, 255, 255, 0));
  accessPointStarted = WiFi.softAP(accessPointName, SAFETRIX_AP_PASSWORD);
  if (accessPointStarted) {
    captiveDnsServer.start(53, "*", apAddress);
    captiveDnsStarted = true;
    char message[100];
    snprintf(message, sizeof(message), "Dashboard: join %s and open http://192.168.4.1/ (Wi-Fi setup: /setup)", accessPointName);
    sendSerialLine(message);
  } else {
    sendSerialLine("Could not start the SAFETRIX Wi-Fi setup access point.");
  }
}

void loadWifiCredentials() {
  wifiPreferences.begin("safetrix", true);
  const String savedSsid = wifiPreferences.getString("ssid", "");
  const String savedPassword = wifiPreferences.getString("password", "");
  wifiPreferences.end();
  savedSsid.toCharArray(activeWifiSsid, sizeof(activeWifiSsid));
  savedPassword.toCharArray(activeWifiPassword, sizeof(activeWifiPassword));
}

void maintainWifiConnection() {
  if (strlen(activeWifiSsid) == 0) return;
  if (WiFi.status() == WL_CONNECTED) {
    if (!localWifiServerStarted) startLocalWifiServer();
    if (!stationConnectionAnnounced) {
      mdnsStarted = MDNS.begin("safetrix-esp32");
      if (mdnsStarted) MDNS.addService("http", "tcp", 80);
      const String address = String("Wi-Fi connected. Local API: http://") + WiFi.localIP().toString() + "/api/status";
      sendSerialLine(address.c_str());
      const String ip = WiFi.localIP().toString();
      notifyWifiStatus("connected", "ESP32 connected to Wi-Fi.", ip.c_str());
      stationConnectionAnnounced = true;
    }
    wifiProvisionPending = false;
    wifiProvisionFailureReported = false;
    return;
  }
  if (stationConnectionAnnounced) {
    if (mdnsStarted) MDNS.end();
    mdnsStarted = false;
    stationConnectionAnnounced = false;
    notifyWifiStatus("connecting", "Wi-Fi connection was lost. Reconnecting.");
  }
  const unsigned long now = millis();
  if (wifiProvisionPending && !wifiProvisionFailureReported &&
      now - wifiProvisionStartedAt >= kWifiProvisionTimeoutMs) {
    notifyWifiStatus("failed", "Could not connect. Check the network name and password.");
    wifiProvisionFailureReported = true;
  }
  if (now - lastWifiRetryAt >= kWifiRetryIntervalMs) {
    lastWifiRetryAt = now;
    WiFi.begin(activeWifiSsid, activeWifiPassword);
  }
}

void postCloudTelemetry() {
  if (!telemetryEnabled || strlen(SAFETRIX_DEVICE_TOKEN) == 0 || WiFi.status() != WL_CONNECTED) return;
  char reading[sizeof(latestReadingJson)];
  portENTER_CRITICAL(&readingMux);
  snprintf(reading, sizeof(reading), "%s", latestReadingJson);
  portEXIT_CRITICAL(&readingMux);

  WiFiClientSecure client;
  client.setCACert(kGoogleTrustServicesRootR1);
  HTTPClient http;
  http.setConnectTimeout(1500);
  http.setTimeout(1500);
  const String url = String("https://") + SAFETRIX_API_HOST + "/api/device/telemetry";
  if (!http.begin(client, url)) return;
  http.addHeader("Authorization", String("Bearer ") + SAFETRIX_DEVICE_TOKEN);
  http.addHeader("Content-Type", "application/json");
  const int status = http.POST(reinterpret_cast<uint8_t *>(reading), strlen(reading));
  if (status < 200 || status >= 300) {
    char message[64];
    snprintf(message, sizeof(message), "Remote telemetry failed: HTTP %d", status);
    sendSerialLine(message);
  }
  http.end();
}

void pollCloudCommand() {
  if (strlen(SAFETRIX_DEVICE_TOKEN) == 0 || WiFi.status() != WL_CONNECTED) return;
  WiFiClientSecure client;
  client.setCACert(kGoogleTrustServicesRootR1);
  HTTPClient http;
  http.setConnectTimeout(1500);
  http.setTimeout(1500);
  const String url = String("https://") + SAFETRIX_API_HOST + "/api/device/commands/next";
  if (!http.begin(client, url)) return;
  http.addHeader("Authorization", String("Bearer ") + SAFETRIX_DEVICE_TOKEN);
  const int status = http.GET();
  if (status == HTTP_CODE_OK) {
    const String response = http.getString();
    const char *commands[] = {
        "START_MONITORING",
        "STOP_MONITORING",
        "BUZZER_TEST",
        "BUZZER_OFF",
    };
    for (const char *command : commands) {
      char pattern[64];
      snprintf(pattern, sizeof(pattern), "\"command\":\"%s\"", command);
      if (response.indexOf(pattern) >= 0) {
        char line[80];
        snprintf(line, sizeof(line), "{\"command\":\"%s\"}", command);
        processCommand(line);
        break;
      }
    }
  } else if (status < 0) {
    char message[64];
    snprintf(message, sizeof(message), "Remote command poll failed: HTTP %d", status);
    sendSerialLine(message);
  }
  http.end();
}

void onMqttMessage(char *, uint8_t *payload, unsigned int length) {
  if (length == 0 || length >= sizeof(commandBuffer)) return;
  char line[sizeof(commandBuffer)];
  memcpy(line, payload, length);
  line[length] = '\0';
  if (line[0] != '{') {
    char wrapped[sizeof(commandBuffer)];
    snprintf(wrapped, sizeof(wrapped), "{\"command\":\"%s\"}", line);
    processCommand(wrapped);
    return;
  }
  processCommand(line);
}

bool mqttConfigured() {
  return strlen(SAFETRIX_MQTT_HOST) > 0 && strlen(SAFETRIX_MQTT_ROOT_CA) > 0;
}

void maintainMqttConnection(unsigned long now) {
  if (!mqttConfigured()) return;
  if (mqttClient.connected()) {
    mqttClient.loop();
    if (telemetryEnabled && now - lastMqttPublishAt >= kCloudIntervalMs) {
      lastMqttPublishAt = now;
      char reading[sizeof(latestReadingJson)];
      portENTER_CRITICAL(&readingMux);
      snprintf(reading, sizeof(reading), "%s", latestReadingJson);
      portEXIT_CRITICAL(&readingMux);
      mqttClient.publish(SAFETRIX_MQTT_TOPIC, reading, false);
    }
    return;
  }
  if (now - lastMqttRetryAt < kMqttRetryIntervalMs) return;
  lastMqttRetryAt = now;

  mqttTlsClient.setCACert(SAFETRIX_MQTT_ROOT_CA);
  mqttClient.setServer(SAFETRIX_MQTT_HOST, SAFETRIX_MQTT_PORT);
  mqttClient.setCallback(onMqttMessage);
  mqttClient.setBufferSize(512);

  char clientId[32];
  snprintf(clientId, sizeof(clientId), "SAFETRIX-%04X", static_cast<uint16_t>(ESP.getEfuseMac()));
  const bool connected = strlen(SAFETRIX_MQTT_USERNAME) > 0
      ? mqttClient.connect(clientId, SAFETRIX_MQTT_USERNAME, SAFETRIX_MQTT_PASSWORD)
      : mqttClient.connect(clientId);
  if (connected) {
    char commandTopic[96];
    snprintf(commandTopic, sizeof(commandTopic), "%s/commands", SAFETRIX_MQTT_TOPIC);
    mqttClient.subscribe(commandTopic);
    sendSerialLine("Secure MQTT connected.");
  }
}

void cloudWorker(void *) {
  unsigned long lastTelemetry = 0;
  unsigned long lastCommandPoll = 0;
  while (true) {
    if (WiFi.status() == WL_CONNECTED) {
      const unsigned long now = millis();
      maintainMqttConnection(now);
      if (strlen(SAFETRIX_DEVICE_TOKEN) > 0 && telemetryEnabled && now - lastTelemetry >= kCloudIntervalMs) {
        lastTelemetry = now;
        postCloudTelemetry();
      }
      if (strlen(SAFETRIX_DEVICE_TOKEN) > 0 && now - lastCommandPoll >= kCommandPollIntervalMs) {
        lastCommandPoll = now;
        pollCloudCommand();
      }
    }
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}
}  // namespace

void setup() {
  pinMode(kTriggerPin, OUTPUT);
  pinMode(kEchoPin, INPUT);
  pinMode(kBuzzerPin, OUTPUT);
  digitalWrite(kTriggerPin, LOW);
  digitalWrite(kBuzzerPin, LOW);
  Serial.begin(115200);
  serialMutex = xSemaphoreCreateMutex();
  wifiProvisionQueue = xQueueCreate(1, sizeof(WifiProvisionRequest));
  if (wifiProvisionQueue == nullptr) sendSerialLine("BLE Wi-Fi provisioning queue could not be created.");

  loadWifiCredentials();
  WiFi.mode(WIFI_AP_STA);
  WiFi.setAutoReconnect(true);
  startWifiAccessPoint();
  startLocalWifiServer();
  if (strlen(activeWifiSsid) > 0) {
    WiFi.setAutoReconnect(true);
    WiFi.begin(activeWifiSsid, activeWifiPassword);
    lastWifiRetryAt = millis();
  }
  if (strlen(SAFETRIX_DEVICE_TOKEN) > 0 || mqttConfigured()) {
    xTaskCreatePinnedToCore(cloudWorker, "safetrix-cloud", 8192, nullptr, 1, nullptr, 0);
  }

  if (!BLE.begin("SAFETRIX-ESP32")) {
    sendSerialLine("BLE initialization failed");
    return;
  }
  BLESecurity security = BLE.getSecurity();
  const uint32_t pairingPasskey = 100000U + (esp_random() % 900000U);
  security.setStaticPassKey(pairingPasskey);
  security.setIOCapability(BLEIOCapability::DisplayOnly);
  security.setAuthenticationMode(true, true, true);
  char passkeyMessage[64];
  snprintf(passkeyMessage, sizeof(passkeyMessage), "BLE provisioning passkey: %06lu", static_cast<unsigned long>(pairingPasskey));
  sendSerialLine(passkeyMessage);

  bleServer = BLE.createServer();
  bleServer.onConnect(onBleClientConnect);
  bleServer.onDisconnect(onBleClientDisconnect);
  BLEService service = bleServer.createService(BLEUUID(kBleServiceUuid));
  bleCharacteristic = service.createCharacteristic(
      BLEUUID(kBleCharacteristicUuid),
      BLEProperty::Read | BLEProperty::Notify | BLEProperty::Write,
      BLEPermission::ReadOpen | BLEPermission::WriteOpen);
  bleCharacteristic.onWrite(onBleWrite);
  bleCommandCharacteristic = service.createCharacteristic(
      BLEUUID(kBleCommandCharacteristicUuid),
      BLEProperty::Write,
      BLEPermission::WriteOpen);
  bleCommandCharacteristic.onWrite(onBleWrite);
  bleWifiStatusCharacteristic = service.createCharacteristic(
      BLEUUID(kBleWifiStatusCharacteristicUuid),
      BLEProperty::Read | BLEProperty::Notify,
      BLEPermission::ReadOpen);
  bleWifiStatusCharacteristic.setValue("{\"wifi\":{\"status\":\"idle\",\"ip\":\"\",\"message\":\"\"}}");
  if (strlen(activeWifiSsid) > 0) {
    wifiProvisionStartedAt = millis();
    wifiProvisionPending = true;
    notifyWifiStatus("connecting", "ESP32 is connecting to saved Wi-Fi settings.");
  }
  bleWifiProvisionCharacteristic = service.createCharacteristic(
      BLEUUID(kBleWifiProvisionCharacteristicUuid),
      BLEProperty::Write,
      BLEPermission::WriteAuthenticated);
  bleWifiProvisionCharacteristic.onWrite(onBleWifiProvisionWrite);
  bleServer.start();
  BLEAdvertising advertising = BLE.getAdvertising();
  advertising.addServiceUUID(BLEUUID(kBleServiceUuid));
  advertising.start();
}

void loop() {
  readCommands();
  applyPendingWifiConfiguration();
  maintainWifiConnection();
  if (captiveDnsStarted) captiveDnsServer.processNextRequest();
  if (localWifiServerStarted) {
    localWifiServer.handleClient();
  }

  const unsigned long now = millis();
  if (serviceDistanceSampler(now)) publishReading();
  buzzerOn = localBuzzerDemand(now);
  digitalWrite(kBuzzerPin, buzzerOn ? HIGH : LOW);
}
