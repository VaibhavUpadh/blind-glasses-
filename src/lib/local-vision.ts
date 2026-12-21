export interface VisionDetection {
  class_name: string;
  class_id: number;
  confidence: number;
  track_id: number | null;
  bbox: [number, number, number, number];
  center: [number, number];
  image_position: "left" | "center" | "right";
}

export interface VisionState {
  status: string;
  model: string;
  model_ready: boolean;
  camera_connected: boolean;
  device: string;
  frame_width: number;
  frame_height: number;
  inference_fps: number;
  updated_at: string | null;
  detections: VisionDetection[];
  error: string | null;
}

export interface VisionSnapshot {
  image_data_url: string;
  captured_at: string | null;
  detections: VisionDetection[];
}

export const LOCAL_VISION_URL =
  process.env.NEXT_PUBLIC_SAFETRIX_VISION_URL?.replace(/\/+$/, "") || "http://127.0.0.1:8765";

type LocalNetworkRequestInit = RequestInit & { targetAddressSpace: "local" };

function localRequestInit(signal?: AbortSignal): LocalNetworkRequestInit {
  return {
    cache: "no-store",
    mode: "cors",
    signal,
    targetAddressSpace: "local",
  } as LocalNetworkRequestInit;
}

async function responseError(response: Response): Promise<Error> {
  let detail = `Local vision service returned HTTP ${response.status}.`;
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === "string" && body.detail) detail = body.detail;
  } catch {
    // Keep the HTTP status when the server does not return JSON.
  }
  return new Error(detail);
}

export async function fetchVisionState(signal?: AbortSignal): Promise<VisionState> {
  const response = await fetch(`${LOCAL_VISION_URL}/api/vision/state`, localRequestInit(signal));
  if (!response.ok) throw await responseError(response);
  return (await response.json()) as VisionState;
}

export async function fetchVisionSnapshot(signal?: AbortSignal): Promise<VisionSnapshot> {
  const response = await fetch(`${LOCAL_VISION_URL}/api/vision/snapshot`, localRequestInit(signal));
  if (!response.ok) throw await responseError(response);
  return (await response.json()) as VisionSnapshot;
}

export async function startVision(signal?: AbortSignal): Promise<void> {
  const response = await fetch(`${LOCAL_VISION_URL}/api/vision/start`, {
    ...localRequestInit(signal),
    method: "POST",
  });
  if (!response.ok) throw await responseError(response);
}

export async function stopVision(signal?: AbortSignal): Promise<void> {
  const response = await fetch(`${LOCAL_VISION_URL}/api/vision/stop`, {
    ...localRequestInit(signal),
    method: "POST",
  });
  if (!response.ok) throw await responseError(response);
}

export async function fetchVisionFrame(signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(`${LOCAL_VISION_URL}/api/vision/frame.jpg`, localRequestInit(signal));
  if (!response.ok) throw await responseError(response);
  return response.blob();
}
