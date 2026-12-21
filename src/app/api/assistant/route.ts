import { NextResponse } from "next/server";

interface AssistantRequest {
  message?: unknown;
  context?: unknown;
  imageDataUrl?: unknown;
  model?: unknown;
}

const GEMINI_MODEL = "google/gemini-2.5-pro";
const DEEPSEEK_MODEL = "deepseek/deepseek-v4-flash";

function isAssistantModel(value: unknown): value is typeof GEMINI_MODEL | typeof DEEPSEEK_MODEL {
  return value === GEMINI_MODEL || value === DEEPSEEK_MODEL;
}

export async function POST(request: Request) {
  const apiKey = process.env.MESH_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "AI assistant is not configured. Add MESH_API_KEY to the server environment." },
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
  if (body.model !== undefined && !isAssistantModel(body.model)) {
    return NextResponse.json({ error: "Choose a supported assistant model." }, { status: 400 });
  }
  const contextText = typeof body.context === "string" ? body.context.slice(0, 2000) : "";
  const imageDataUrl = typeof body.imageDataUrl === "string" ? body.imageDataUrl : undefined;
  if (imageDataUrl && (imageDataUrl.length > 7_000_000 || !/^data:image\/(jpeg|png|webp);base64,/.test(imageDataUrl))) {
    return NextResponse.json({ error: "Image must be JPEG, PNG, or WebP and smaller than 5 MB." }, { status: 400 });
  }
  const model = imageDataUrl ? GEMINI_MODEL : isAssistantModel(body.model) ? body.model : DEEPSEEK_MODEL;

  const userContent = imageDataUrl
    ? [
        { type: "text", text: `${body.message.trim()}\n\nCurrent device context (may be unavailable): ${contextText || "not provided"}` },
        { type: "image_url", image_url: { url: imageDataUrl, detail: "low" } },
      ]
    : `${body.message.trim()}\n\nCurrent device context (may be unavailable): ${contextText || "not provided"}`;

  let response: Response;
  try {
    response = await fetch("https://api.meshapi.ai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 300,
        messages: [
          {
            role: "system",
            content:
              "You are SAFETRIX, an experimental assistive technology assistant. Answer clearly and briefly for spoken use, usually in one to three short sentences. Never claim the system guarantees safety or replaces a white cane. Never invent sensor readings, detections, location, or navigation instructions. Treat supplied browser object detections as uncertain model outputs, and image positions (left/center/right) as positions in the image only, never physical distance. Treat the ultrasonic reading as a single forward distance only; it cannot identify a camera-detected object or tell whether turning is safe. For immediate hazards, defer to local sensor alerts. When describing an image, mention uncertainty and possible missed hazards.",
          },
          { role: "user", content: userContent },
        ],
      }),
    });
  } catch {
    return NextResponse.json({ error: "The AI service could not be reached. Check the server network and try again." }, { status: 502 });
  }

  if (!response.ok) {
    const error =
      response.status === 401 || response.status === 403
        ? "Mesh API rejected the server credentials. Check that MESH_API_KEY is active."
        : response.status === 402
          ? "Mesh API could not process the request. Check the account balance and spending limits."
          : response.status === 404
            ? "The selected model is unavailable for this Mesh API key."
            : response.status === 429
              ? "Mesh API rate limit reached. Wait a moment and try again."
              : "Mesh API could not process the request. Check model access and try again.";
    const status = response.status === 401 || response.status === 403 ? 502 : response.status;
    return NextResponse.json({ error }, { status });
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
