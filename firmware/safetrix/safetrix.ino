#include <Arduino.h>
#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <string>
#include <string.h>

namespace {
constexpr char kBleServiceUuid[] = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
constexpr char kBleCharacteristicUuid[] = "beb5483e-36e1-4688-b7f5-ea07361b26a8";
constexpr uint8_t kTriggerPin = 5;
constexpr uint8_t kEchoPin = 18;
constexpr uint8_t kBuzzerPin = 19;
constexpr unsigned long kEchoTimeoutMicros = 30000;
constexpr unsigned long kSampleIntervalMs = 120;
constexpr float kWarningDistanceCm = 80.0f;
constexpr float kCriticalDistanceCm = 30.0f;

bool telemetryEnabled = true;
bool sensorAvailable = false;
bool buzzerOn = false;
float distanceCm = 0.0f;
unsigned long lastSampleAt = 0;
unsigned long buzzerTestUntil = 0;
char commandBuffer[128];
size_t commandLength = 0;
char bleCommandBuffer[128];
size_t bleCommandLength = 0;
BLECharacteristic *bleCharacteristic = nullptr;
bool bleClientConnected = false;

void notifyBleLine(const char *line) {
  if (bleCharacteristic == nullptr || !bleClientConnected) return;
  const size_t length = strlen(line);
  for (size_t offset = 0; offset < length; offset += 20) {
    const size_t chunkLength = min(static_cast<size_t>(20), length - offset);
    uint8_t chunk[20];
    memcpy(chunk, line + offset, chunkLength);
    bleCharacteristic->setValue(chunk, chunkLength);
    bleCharacteristic->notify();
    delay(5);
  }
  uint8_t newline = '\n';
  bleCharacteristic->setValue(&newline, 1);
  bleCharacteristic->notify();
  delay(5);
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
  Serial.println(acknowledgement);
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

class CommandCallbacks final : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *characteristic) override {
    const std::string value = characteristic->getValue();
    for (const char incoming : value) {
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
};

class ServerCallbacks final : public BLEServerCallbacks {
  void onConnect(BLEServer *) override {
    bleClientConnected = true;
  }

  void onDisconnect(BLEServer *) override {
    bleClientConnected = false;
    BLEDevice::startAdvertising();
  }
};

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
  if (!telemetryEnabled) {
    return;
  }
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
  Serial.println(reading);
  notifyBleLine(reading);
}
}  // namespace

void setup() {
  pinMode(kTriggerPin, OUTPUT);
  pinMode(kEchoPin, INPUT);
  pinMode(kBuzzerPin, OUTPUT);
  digitalWrite(kTriggerPin, LOW);
  digitalWrite(kBuzzerPin, LOW);
  Serial.begin(115200);

  BLEDevice::setMTU(128);
  BLEDevice::init("SAFETRIX-ESP32");
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());
  BLEService *service = server->createService(kBleServiceUuid);
  bleCharacteristic = service->createCharacteristic(
      kBleCharacteristicUuid,
      BLECharacteristic::PROPERTY_READ |
          BLECharacteristic::PROPERTY_WRITE |
          BLECharacteristic::PROPERTY_NOTIFY);
  bleCharacteristic->addDescriptor(new BLE2902());
  bleCharacteristic->setCallbacks(new CommandCallbacks());
  service->start();
  BLEAdvertising *advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(kBleServiceUuid);
  advertising->start();
}

void loop() {
  readCommands();

  const unsigned long now = millis();
  if (now - lastSampleAt >= kSampleIntervalMs) {
    lastSampleAt = now;
    sampleDistance();
    buzzerOn = localBuzzerDemand(now);
    digitalWrite(kBuzzerPin, buzzerOn ? HIGH : LOW);
    publishReading();
  }
}
