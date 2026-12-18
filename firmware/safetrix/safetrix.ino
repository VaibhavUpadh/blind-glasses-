#include <Arduino.h>

namespace {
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

void sendAcknowledgement(const char *command, bool success, const char *message) {
  Serial.printf(
      "{\"ack\":\"%s\",\"ok\":%s,\"message\":\"%s\"}\n",
      command,
      success ? "true" : "false",
      message);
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
  if (!sensorAvailable) {
    Serial.printf("{\"sensor\":\"no_echo\",\"buzzer\":\"%s\"}\n", buzzerOn ? "on" : "off");
    return;
  }
  Serial.printf(
      "{\"distance_cm\":%.1f,\"sensor\":\"ok\",\"buzzer\":\"%s\"}\n",
      distanceCm,
      buzzerOn ? "on" : "off");
}
}  // namespace

void setup() {
  pinMode(kTriggerPin, OUTPUT);
  pinMode(kEchoPin, INPUT);
  pinMode(kBuzzerPin, OUTPUT);
  digitalWrite(kTriggerPin, LOW);
  digitalWrite(kBuzzerPin, LOW);
  Serial.begin(115200);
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
