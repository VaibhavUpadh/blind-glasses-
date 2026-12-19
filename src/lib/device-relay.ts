import { timingSafeEqual } from "node:crypto";

export function isAuthorized(request: Request, expected: string | undefined) {
  const authorization = request.headers.get("authorization") ?? "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!expected || !supplied) return false;
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export async function redisCommand<T>(...command: Array<string | number>): Promise<T> {
  const configuredUrl = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!configuredUrl || !token) throw new Error("Remote Wi-Fi relay is not configured. Set Upstash Redis environment variables.");

  const trimmedUrl = configuredUrl.trim();
  const unquotedUrl =
    (trimmedUrl.startsWith('"') && trimmedUrl.endsWith('"')) ||
    (trimmedUrl.startsWith("'") && trimmedUrl.endsWith("'"))
      ? trimmedUrl.slice(1, -1).trim()
      : trimmedUrl;
  let url: URL;
  try {
    url = new URL(unquotedUrl);
  } catch {
    throw new Error("UPSTASH_REDIS_REST_URL must be a valid HTTPS REST URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("UPSTASH_REDIS_REST_URL must be a valid HTTPS REST URL.");
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("The remote Wi-Fi data store returned an error.");

  const payload = (await response.json()) as { result?: T; error?: string };
  if (payload.error) throw new Error("The remote Wi-Fi data store rejected the request.");
  return payload.result as T;
}

export function relayErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "The remote Wi-Fi relay failed.";
}
