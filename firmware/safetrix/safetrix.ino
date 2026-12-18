#include <Arduino.h>
#include <BLE.h>
#include <ESPmDNS.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <string.h>

#if __has_include("arduino_secrets.h")
#include "arduino_secrets.h"
#endif

#ifndef SAFETRIX_WIFI_SSID
#define SAFETRIX_WIFI_SSID ""
#endif
#ifndef SAFETRIX_WIFI_PASSWORD
#define SAFETRIX_WIFI_PASSWORD ""
#endif
#ifndef SAFETRIX_API_HOST
#define SAFETRIX_API_HOST "blind-glasses.vercel.app"
#endif
#ifndef SAFETRIX_DEVICE_TOKEN
#define SAFETRIX_DEVICE_TOKEN ""
#endif

namespace {
constexpr char kBleServiceUuid[] = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
constexpr char kBleCharacteristicUuid[] = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
constexpr uint8_t kTriggerPin = 5;
constexpr uint8_t kEchoPin = 18;
constexpr uint8_t kBuzzerPin = 19;
constexpr unsigned long kEchoTimeoutMicros = 30000;
constexpr unsigned long kSampleIntervalMs = 120;
constexpr unsigned long kCloudIntervalMs = 1500;
constexpr unsigned long kCommandPollIntervalMs = 1200;
constexpr unsigned long kWifiRetryIntervalMs = 10000;
constexpr float kWarningDistanceCm = 80.0f;
constexpr float kCriticalDistanceCm = 30.0f;

volatile bool telemetryEnabled = true;
bool sensorAvailable = false;
bool buzzerOn = false;
float distanceCm = 0.0f;
unsigned long lastSampleAt = 0;
unsigned long lastWifiRetryAt = 0;
volatile unsigned long buzzerTestUntil = 0;
char commandBuffer[128];
size_t commandLength = 0;
char bleCommandBuffer[128];
size_t bleCommandLength = 0;
BLEServer bleServer;
BLECharacteristic bleCharacteristic;
bool bleClientConnected = false;
WebServer localWifiServer(80);
bool localWifiServerStarted = false;
char latestReadingJson[128] = "{\"sensor\":\"no_echo\",\"buzzer\":\"off\"}";
portMUX_TYPE readingMux = portMUX_INITIALIZER_UNLOCKED;
SemaphoreHandle_t serialMutex = nullptr;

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

void notifyBleLine(const char *line) {
  if (!bleCharacteristic || !bleClientConnected) return;
  const size_t length = strlen(line);
  for (size_t offset = 0; offset < length; offset += 20) {
    const size_t chunkLength = min(static_cast<size_t>(20), length - offset);
    uint8_t chunk[20];
    memcpy(chunk, line + offset, chunkLength);
    bleCharacteristic.notify(chunk, chunkLength);
  }
  uint8_t newline = '\n';
  bleCharacteristic.notify(&newline, 1);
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
      bleCommandLength = 0;
    } else if (bleCommandLength < sizeof(bleCommandBuffer) - 1) {
      bleCommandBuffer[bleCommandLength++] = incoming;
    } else {
      bleCommandLength = 0;
      sendAcknowledgement("UNKNOWN", false, "command line too long");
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

void sampleDistance() {
  digitalWrite(kTriggerPin, LOW);
  delayMicroseconds(2);
  digitalWrite(kTriggerPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(kTriggerPin, LOW);

  const unsigned long duration = pulseIn(kEchoPin, HIGH, kEchoTimeoutMicros);
  sensorAvailable = duration > 0;
  if (sensorAvailable) {
    distanceCm = duration * 0.0343f / 2.0f;
  }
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
  localWifiServer.on("/api/status", HTTP_GET, handleLocalStatus);
  localWifiServer.on("/api/status", HTTP_OPTIONS, handleLocalOptions);
  localWifiServer.on("/api/command", HTTP_POST, handleLocalCommand);
  localWifiServer.on("/api/command", HTTP_OPTIONS, handleLocalOptions);
  localWifiServer.begin();
  localWifiServerStarted = true;
}

void maintainWifiConnection() {
  if (strlen(SAFETRIX_WIFI_SSID) == 0) return;
  if (WiFi.status() == WL_CONNECTED) {
    if (!localWifiServerStarted) {
      startLocalWifiServer();
      if (MDNS.begin("safetrix-esp32")) {
        MDNS.addService("http", "tcp", 80);
      }
      const String address = String("Local Wi-Fi API: http://") + WiFi.localIP().toString() + "/api/status";
      sendSerialLine(address.c_str());
    }
    return;
  }
  if (localWifiServerStarted) {
    localWifiServer.stop();
    MDNS.end();
    localWifiServerStarted = false;
  }
  const unsigned long now = millis();
  if (now - lastWifiRetryAt >= kWifiRetryIntervalMs) {
    lastWifiRetryAt = now;
    WiFi.begin(SAFETRIX_WIFI_SSID, SAFETRIX_WIFI_PASSWORD);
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

void cloudWorker(void *) {
  unsigned long lastTelemetry = 0;
  unsigned long lastCommandPoll = 0;
  while (true) {
    if (WiFi.status() == WL_CONNECTED && strlen(SAFETRIX_DEVICE_TOKEN) > 0) {
      const unsigned long now = millis();
      if (now - lastTelemetry >= kCloudIntervalMs) {
        lastTelemetry = now;
        postCloudTelemetry();
      }
      if (now - lastCommandPoll >= kCommandPollIntervalMs) {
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

  if (strlen(SAFETRIX_WIFI_SSID) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(SAFETRIX_WIFI_SSID, SAFETRIX_WIFI_PASSWORD);
    lastWifiRetryAt = millis();
  }
  if (strlen(SAFETRIX_DEVICE_TOKEN) > 0) {
    xTaskCreatePinnedToCore(cloudWorker, "safetrix-cloud", 8192, nullptr, 1, nullptr, 0);
  }

  if (!BLE.begin("SAFETRIX-ESP32")) {
    sendSerialLine("BLE initialization failed");
    return;
  }
  bleServer = BLE.createServer();
  bleServer.onConnect(onBleClientConnect);
  bleServer.onDisconnect(onBleClientDisconnect);
  BLEService service = bleServer.createService(BLEUUID(kBleServiceUuid));
  bleCharacteristic = service.createCharacteristic(
      BLEUUID(kBleCharacteristicUuid),
      BLEProperty::Read | BLEProperty::Write | BLEProperty::Notify,
      BLEPermission::ReadWriteOpen);
  bleCharacteristic.onWrite(onBleWrite);
  bleServer.start();
  BLEAdvertising advertising = BLE.getAdvertising();
  advertising.addServiceUUID(BLEUUID(kBleServiceUuid));
  advertising.start();
}

void loop() {
  readCommands();
  maintainWifiConnection();
  if (localWifiServerStarted) {
    localWifiServer.handleClient();
  }

  const unsigned long now = millis();
  if (now - lastSampleAt >= kSampleIntervalMs) {
    lastSampleAt = now;
    sampleDistance();
    buzzerOn = localBuzzerDemand(now);
    digitalWrite(kBuzzerPin, buzzerOn ? HIGH : LOW);
    publishReading();
  }
}
