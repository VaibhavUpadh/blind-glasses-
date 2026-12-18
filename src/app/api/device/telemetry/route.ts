import { NextResponse } from "next/server";
import { isAuthorized, redisCommand, relayErrorMessage } from "@/lib/device-relay";

interface TelemetryPayload {
  distance_cm?: unknown;
  sensor?: unknown;
  buzzer?: unknown;
}

export async function POST(request: Request) {
  if (!isAuthorized(request, process.env.SAFETRIX_DEVICE_TOKEN)) {
    return NextResponse.json({ error: "Device authentication failed." }, { status: 401 });
  }

  let payload: TelemetryPayload;
  try {
    payload = (await request.json()) as TelemetryPayload;
  } catch {
    return NextResponse.json({ error: "Telemetry must be valid JSON." }, { status: 400 });
  }

  const sensor = payload.sensor === "ok" || payload.sensor === "no_echo" ? payload.sensor : null;
  const distance = payload.distance_cm;
  const buzzer = payload.buzzer === "on" || payload.buzzer === "off" ? payload.buzzer : "unknown";
  if (!sensor || (sensor === "ok" && (typeof distance !== "number" || !Number.isFinite(distance) || distance < 0 || distance > 1000))) {
    return NextResponse.json({ error: "Telemetry must contain a valid sensor status and distance." }, { status: 400 });
  }
  const reading = {
    distance_cm: sensor === "ok" ? distance : null,
    sensor,
    buzzer,
    received_at: Date.now(),
  };

  try {
    await redisCommand("SET", "safetrix:latest", JSON.stringify(reading), "EX", 20);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: relayErrorMessage(error) }, { status: 503 });
  }
}

export async function GET(request: Request) {
  if (!isAuthorized(request, process.env.SAFETRIX_WEB_TOKEN)) {
    return NextResponse.json({ error: "Remote dashboard access key is invalid." }, { status: 401 });
  }

  try {
    const stored = await redisCommand<string | null>("GET", "safetrix:latest");
    if (!stored) return NextResponse.json({ reading: null });
    const parsed = JSON.parse(stored) as TelemetryPayload & { received_at?: unknown };
    const fresh =
      typeof parsed.received_at === "number" &&
      Number.isFinite(parsed.received_at) &&
      Date.now() - parsed.received_at < 15_000;
    if (!fresh) return NextResponse.json({ reading: null });
    return NextResponse.json({ reading: parsed });
  } catch (error) {
    return NextResponse.json({ error: relayErrorMessage(error) }, { status: 503 });
  }
}
