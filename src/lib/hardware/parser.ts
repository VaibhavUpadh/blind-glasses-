import type { SensorReading, SensorTransport } from "@/types/hardware";

export function parseSensorLine(line: string, transport: SensorTransport = "unknown"): SensorReading | null {
  const text = line.trim();
  if (!text) return null;

  try {
    const payload = JSON.parse(text) as {
      distance_cm?: unknown;
      sensor?: unknown;
      buzzer?: unknown;
    };
    if (!("distance_cm" in payload) && !("sensor" in payload)) return null;
    const distance =
      typeof payload.distance_cm === "number" && Number.isFinite(payload.distance_cm)
        ? payload.distance_cm
        : null;
    const sensorValue = typeof payload.sensor === "string" ? payload.sensor.toLowerCase() : "";
    const sensor =
      sensorValue === "no_echo"
        ? "no_echo"
        : sensorValue === "ok" && distance !== null
          ? "available"
          : "unavailable";
    const buzzerValue = typeof payload.buzzer === "string" ? payload.buzzer.toLowerCase() : "";

    return {
      distanceCm: sensor === "available" ? distance : null,
      sensor,
      buzzer: buzzerValue === "on" || buzzerValue === "off" ? buzzerValue : "unknown",
      transport,
      receivedAt: Date.now(),
      raw: text,
    };
  } catch {
    const numeric = Number(text);
    if (!Number.isFinite(numeric) || numeric < 0) return null;
    return {
      distanceCm: numeric,
      sensor: "available",
      buzzer: "unknown",
      transport,
      receivedAt: Date.now(),
      raw: text,
    };
  }
}
