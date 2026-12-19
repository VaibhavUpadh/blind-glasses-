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

void handleConfigurationPage() {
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
  localWifiServer.on("/", HTTP_GET, handleConfigurationPage);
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
  if (strlen(SAFETRIX_AP_PASSWORD) < 12) {
    sendSerialLine("Wi-Fi setup AP disabled: configure a unique SAFETRIX_AP_PASSWORD of at least 12 characters.");
    return;
  }
  const uint8_t mac[6] = {
      static_cast<uint8_t>(ESP.getEfuseMac() >> 40),
      static_cast<uint8_t>(ESP.getEfuseMac() >> 32),
      static_cast<uint8_t>(ESP.getEfuseMac() >> 24),
      static_cast<uint8_t>(ESP.getEfuseMac() >> 16),
      static_cast<uint8_t>(ESP.getEfuseMac() >> 8),
      static_cast<uint8_t>(ESP.getEfuseMac()),
  };
  snprintf(accessPointName, sizeof(accessPointName), "SAFETRIX-%02X%02X", mac[4], mac[5]);
  WiFi.mode(WIFI_AP_STA);
  const IPAddress apAddress(192, 168, 4, 1);
  WiFi.softAPConfig(apAddress, apAddress, IPAddress(255, 255, 255, 0));
  accessPointStarted = WiFi.softAP(accessPointName, SAFETRIX_AP_PASSWORD);
  if (accessPointStarted) {
    captiveDnsServer.start(53, "*", apAddress);
    captiveDnsStarted = true;
    char message[100];
    snprintf(message, sizeof(message), "Wi-Fi setup: join %s and open http://192.168.4.1/", accessPointName);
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
      BLEProperty::Read | BLEProperty::Notify,
      BLEPermission::ReadOpen);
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
