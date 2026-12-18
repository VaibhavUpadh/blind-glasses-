import { NextResponse } from "next/server";

interface RouteRequest {
  origin?: { latitude?: unknown; longitude?: unknown };
  destination?: { latitude?: unknown; longitude?: unknown };
}

function isCoordinate(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

export async function POST(request: Request) {
  const apiKey = process.env.ORS_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Walking routes require an ORS_API_KEY server setting. Add it in your deployment environment." },
      { status: 503 },
    );
  }

  let body: RouteRequest;
  try {
    body = (await request.json()) as RouteRequest;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const origin = body.origin;
  const destination = body.destination;
  if (
    !origin ||
    !destination ||
    !isCoordinate(origin.latitude, -90, 90) ||
    !isCoordinate(origin.longitude, -180, 180) ||
    !isCoordinate(destination.latitude, -90, 90) ||
    !isCoordinate(destination.longitude, -180, 180)
  ) {
    return NextResponse.json({ error: "Valid origin and destination coordinates are required." }, { status: 400 });
  }

  let response: Response;
  try {
    response = await fetch("https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson", {
      method: "POST",
      headers: { Authorization: apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        coordinates: [
          [origin.longitude, origin.latitude],
          [destination.longitude, destination.latitude],
        ],
        instructions: true,
      }),
    });
  } catch {
    return NextResponse.json({ error: "The routing service could not be reached." }, { status: 502 });
  }
  if (!response.ok) {
    const reason =
      response.status === 401 || response.status === 403
        ? "Check that the ORS_API_KEY is active and has directions access."
        : response.status === 429
          ? "The routing service rate limit or quota was reached."
          : response.status === 410
            ? "The routing provider endpoint is no longer available."
          : "Check the destination and try again.";
    return NextResponse.json(
      { error: `OpenRouteService rejected the request (HTTP ${response.status}). ${reason}` },
      { status: 502 },
    );
  }

  let result: {
    features?: Array<{
      geometry?: { coordinates?: number[][] };
      properties?: {
        summary?: { distance?: number; duration?: number };
        segments?: Array<{
          steps?: Array<{
            instruction?: string;
            distance?: number;
            duration?: number;
            way_points?: number[];
          }>;
        }>;
      };
    }>;
  };
  try {
    result = (await response.json()) as typeof result;
  } catch {
    return NextResponse.json({ error: "The routing provider returned an unreadable response." }, { status: 502 });
  }
  const feature = result.features?.[0];
  const summary = feature?.properties?.summary;
  const coordinates = feature?.geometry?.coordinates;
  if (!summary || !Array.isArray(coordinates) || !coordinates.length) {
    return NextResponse.json({ error: "The routing provider returned no route." }, { status: 502 });
  }

  const steps =
    feature.properties?.segments?.flatMap((segment) =>
      (segment.steps ?? []).map((step) => ({
        instruction: step.instruction ?? "",
        distanceM: step.distance ?? 0,
        durationS: step.duration ?? 0,
        coordinateIndex: step.way_points?.[0] ?? 0,
      })),
    ) ?? [];
  return NextResponse.json({
    distanceM: summary.distance,
    durationS: summary.duration,
    coordinates,
    steps: steps.filter((step) => step.instruction),
  });
}
