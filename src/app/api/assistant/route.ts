import { NextResponse } from "next/server";

interface AssistantRequest {
  message?: unknown;
  context?: unknown;
  imageDataUrl?: unknown;
}

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "AI assistant is not configured. Add OPENAI_API_KEY to the server environment." },
      { status: 503 },
    );
  }

  let body: AssistantRequest;
  try {
    body = (await request.json()) as AssistantRequest;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (typeof body.message !== "string" || body.message.trim().length === 0 || body.message.length > 2000) {
    return NextResponse.json({ error: "Provide a message between 1 and 2000 characters." }, { status: 400 });
  }
  const contextText = typeof body.context === "string" ? body.context.slice(0, 2000) : "";
  const imageDataUrl = typeof body.imageDataUrl === "string" ? body.imageDataUrl : undefined;
  if (imageDataUrl && (imageDataUrl.length > 7_000_000 || !/^data:image\/(jpeg|png|webp);base64,/.test(imageDataUrl))) {
    return NextResponse.json({ error: "Image must be JPEG, PNG, or WebP and smaller than 5 MB." }, { status: 400 });
  }

  const userContent = imageDataUrl
    ? [
        { type: "text", text: `${body.message.trim()}\n\nCurrent device context (may be unavailable): ${contextText || "not provided"}` },
        { type: "image_url", image_url: { url: imageDataUrl, detail: "low" } },
      ]
    : `${body.message.trim()}\n\nCurrent device context (may be unavailable): ${contextText || "not provided"}`;

  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.3,
        max_tokens: 300,
        messages: [
          {
            role: "system",
            content:
              "You are SAFETRIX, an experimental assistive technology assistant. Never claim the system guarantees safety or replaces a white cane. Never invent sensor readings, location, or navigation instructions. Treat the ultrasonic reading as a single forward distance only; it cannot tell whether turning is safe. For immediate hazards, defer to local sensor alerts. When describing an image, mention uncertainty and possible missed hazards.",
          },
          { role: "user", content: userContent },
        ],
      }),
    });
  } catch {
    return NextResponse.json({ error: "The AI service could not be reached. Check the server network and try again." }, { status: 502 });
  }

  if (!response.ok) {
    const status = response.status === 401 || response.status === 403 ? 502 : response.status;
    return NextResponse.json({ error: "The AI provider rejected the request. Check server configuration and try again." }, { status });
  }

  let result: { choices?: Array<{ message?: { content?: unknown } }> };
  try {
    result = (await response.json()) as typeof result;
  } catch {
    return NextResponse.json({ error: "The AI provider returned an unreadable response." }, { status: 502 });
  }
  const answer = result.choices?.[0]?.message?.content;
  if (typeof answer !== "string" || !answer.trim()) {
    return NextResponse.json({ error: "The AI provider returned no response." }, { status: 502 });
  }
  return NextResponse.json({ answer: answer.trim() });
}
