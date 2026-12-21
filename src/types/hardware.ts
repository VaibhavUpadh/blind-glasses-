export type SensorStatus = "available" | "no_echo" | "unavailable";
export type SensorTransport = "usb" | "wifi" | "bluetooth" | "unknown";

export interface SensorReading {
  distanceCm: number | null;
  sensor: SensorStatus;
  buzzer: "on" | "off" | "unknown";
  transport: SensorTransport;
  receivedAt: number;
  raw: string;
  deviceStatus?: string;
}

export type ObstacleState = "safe" | "caution" | "warning" | "critical" | "unavailable";
