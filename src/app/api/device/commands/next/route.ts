import { NextResponse } from "next/server";
import { isAuthorized, redisCommand, relayErrorMessage } from "@/lib/device-relay";

export async function GET(request: Request) {
  if (!isAuthorized(request, process.env.SAFETRIX_DEVICE_TOKEN)) {
    return NextResponse.json({ error: "Device authentication failed." }, { status: 401 });
  }

  try {
    const command = await redisCommand<string | null>("LPOP", "safetrix:commands");
    return NextResponse.json({ command });
  } catch (error) {
    return NextResponse.json({ error: relayErrorMessage(error) }, { status: 503 });
  }
}
