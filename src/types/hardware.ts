export type SensorStatus = "available" | "no_echo" | "unavailable";

export interface SensorReading {
  distanceCm: number | null;
  sensor: SensorStatus;
  buzzer: "on" | "off" | "unknown";
  receivedAt: number;
  raw: string;
}

export type ObstacleState = "safe" | "caution" | "warning" | "critical" | "unavailable";
