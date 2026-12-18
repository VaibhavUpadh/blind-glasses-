import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 160) {
    return NextResponse.json({ error: "Enter a destination between 2 and 160 characters." }, { status: 400 });
  }

  let response: Response;
  try {
    response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`,
      { headers: { "User-Agent": "SAFETRIX-AssistivePrototype/1.0" }, next: { revalidate: 60 } },
    );
  } catch {
    return NextResponse.json({ error: "Destination search is temporarily unavailable." }, { status: 502 });
  }
  if (!response.ok) {
    return NextResponse.json({ error: "Destination search returned an error. Try again shortly." }, { status: 502 });
  }

  const entries = (await response.json()) as Array<{ display_name?: string; lat?: string; lon?: string }>;
  const destinations = entries
    .map((entry) => ({
      name: entry.display_name ?? "",
      latitude: Number(entry.lat),
      longitude: Number(entry.lon),
    }))
    .filter((entry) => entry.name && Number.isFinite(entry.latitude) && Number.isFinite(entry.longitude));
  return NextResponse.json({ destinations });
}
