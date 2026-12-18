import { NextResponse } from "next/server";
import { isAuthorized, redisCommand, relayErrorMessage } from "@/lib/device-relay";

const ALLOWED_COMMANDS = new Set([
  "START_MONITORING",
  "STOP_MONITORING",
  "BUZZER_TEST",
  "BUZZER_OFF",
]);

export async function POST(request: Request) {
  if (!isAuthorized(request, process.env.SAFETRIX_WEB_TOKEN)) {
    return NextResponse.json({ error: "Remote dashboard access key is invalid." }, { status: 401 });
  }

  let body: { command?: unknown };
  try {
    body = (await request.json()) as { command?: unknown };
  } catch {
    return NextResponse.json({ error: "Command must be valid JSON." }, { status: 400 });
  }
  if (typeof body.command !== "string" || !ALLOWED_COMMANDS.has(body.command)) {
    return NextResponse.json({ error: "Unsupported hardware command." }, { status: 400 });
  }

  try {
    await redisCommand("RPUSH", "safetrix:commands", body.command);
    await redisCommand("LTRIM", "safetrix:commands", -10, -1);
    return NextResponse.json({ ok: true, queued: body.command });
  } catch (error) {
    return NextResponse.json({ error: relayErrorMessage(error) }, { status: 503 });
  }
}
