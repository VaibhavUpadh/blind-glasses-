"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { DetectedObject, ObjectDetection } from "@tensorflow-models/coco-ssd";

export interface BrowserVisionDetection {
  class_name: string;
  confidence: number;
  track_id: number;
  bbox: [number, number, number, number];
  center: [number, number];
  image_position: "left" | "center" | "right";
}

export interface BrowserVisionState {
  status: "disconnected" | "starting" | "running" | "error";
  model: string;
  device: string;
  model_ready: boolean;
  camera_connected: boolean;
  frame_width: number;
  frame_height: number;
  inference_fps: number;
  updated_at: string | null;
  detections: BrowserVisionDetection[];
  error: string | null;
}

export interface BrowserVisionSnapshot {
  image_data_url: string;
  captured_at: string;
  detections: BrowserVisionDetection[];
}

interface Track {
  className: string;
  bbox: [number, number, number, number];
  id: number;
  seenAt: number;
}

interface BrowserVisionContextValue {
  state: BrowserVisionState;
  startCamera: () => Promise<void>;
  stopCamera: () => void;
  attachCanvas: (canvas: HTMLCanvasElement | null) => void;
  captureSnapshot: () => BrowserVisionSnapshot;
}

const initialState: BrowserVisionState = {
  status: "disconnected",
  model: "TensorFlow.js COCO-SSD",
  device: "browser",
  model_ready: false,
  camera_connected: false,
  frame_width: 0,
  frame_height: 0,
  inference_fps: 0,
  updated_at: null,
  detections: [],
  error: null,
};

const BrowserVisionContext = createContext<BrowserVisionContextValue | null>(null);

function intersectionOverUnion(
  first: [number, number, number, number],
  second: [number, number, number, number],
): number {
  const left = Math.max(first[0], second[0]);
  const top = Math.max(first[1], second[1]);
  const right = Math.min(first[0] + first[2], second[0] + second[2]);
  const bottom = Math.min(first[1] + first[3], second[1] + second[3]);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = first[2] * first[3] + second[2] * second[3] - intersection;
  return union > 0 ? intersection / union : 0;
}

function drawPreview(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  detections: BrowserVisionDetection[],
): void {
  if (!video.videoWidth || !video.videoHeight) return;
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
  const context = canvas.getContext("2d");
  if (!context) return;

  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  for (const detection of detections) {
    const [x, y, width, height] = detection.bbox;
    const color = `hsl(${(detection.track_id * 67) % 360} 88% 62%)`;
    const label = `${detection.class_name} ${Math.round(detection.confidence * 100)}% · #${detection.track_id}`;
    context.font = "600 14px Arial";
    const labelWidth = context.measureText(label).width + 12;
    const labelHeight = 23;
    const labelY = Math.max(0, y - labelHeight);

    context.strokeStyle = color;
    context.lineWidth = Math.max(2, canvas.width / 320);
    context.strokeRect(x, y, width, height);
    context.fillStyle = color;
    context.fillRect(x, labelY, labelWidth, labelHeight);
    context.fillStyle = "#071016";
    context.fillText(label, x + 6, labelY + 16);
  }
}

function toTrackedDetections(
  predictions: DetectedObject[],
  previousTracks: Track[],
  nextId: { current: number },
  width: number,
  now: number,
): { detections: BrowserVisionDetection[]; tracks: Track[] } {
  const usedTrackIds = new Set<number>();
  const tracks: Track[] = [];
  const detections: BrowserVisionDetection[] = predictions.map((prediction) => {
    const bbox: [number, number, number, number] = [
      prediction.bbox[0],
      prediction.bbox[1],
      prediction.bbox[2],
      prediction.bbox[3],
    ];
    let bestTrack: Track | undefined;
    let bestOverlap = 0.25;
    for (const track of previousTracks) {
      if (track.className !== prediction.class || usedTrackIds.has(track.id)) continue;
      const overlap = intersectionOverUnion(track.bbox, bbox);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestTrack = track;
      }
    }

    const trackId = bestTrack?.id ?? nextId.current++;
    usedTrackIds.add(trackId);
    tracks.push({ className: prediction.class, bbox, id: trackId, seenAt: now });
    const centerX = bbox[0] + bbox[2] / 2;
    const relativeCenterX = width > 0 ? centerX / width : 0.5;
    return {
      class_name: prediction.class,
      confidence: prediction.score,
      track_id: trackId,
      bbox,
      center: [centerX, bbox[1] + bbox[3] / 2] as [number, number],
      image_position: relativeCenterX < 0.37 ? "left" : relativeCenterX > 0.63 ? "right" : "center",
    };
  });

  for (const previous of previousTracks) {
    if (!usedTrackIds.has(previous.id) && now - previous.seenAt < 900) tracks.push(previous);
  }

  return { detections, tracks };
}

export function BrowserVisionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(initialState);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const modelRef = useRef<ObjectDetection | null>(null);
  const detectionsRef = useRef<BrowserVisionDetection[]>([]);
  const tracksRef = useRef<Track[]>([]);
  const nextTrackIdRef = useRef(1);
  const loopActiveRef = useRef(false);
  const startingRef = useRef(false);
  const sessionRef = useRef(0);

  const stopCamera = useCallback(() => {
    sessionRef.current += 1;
    loopActiveRef.current = false;
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    detectionsRef.current = [];
    tracksRef.current = [];
    if (canvasRef.current) {
      const context = canvasRef.current.getContext("2d");
      context?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setState({
      ...initialState,
      model_ready: modelRef.current !== null,
      status: "disconnected",
      error: null,
    });
  }, []);

  const attachCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    canvasRef.current = canvas;
    const video = videoRef.current;
    if (canvas && video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      drawPreview(video, canvas, detectionsRef.current);
    }
  }, []);

  const captureSnapshot = useCallback((): BrowserVisionSnapshot => {
    const video = videoRef.current;
    if (!video || !state.camera_connected || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      throw new Error("Start the laptop camera in AI Vision before asking about its view.");
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not capture a frame from the laptop camera.");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return {
      image_data_url: canvas.toDataURL("image/jpeg", 0.88),
      captured_at: new Date().toISOString(),
      detections: detectionsRef.current,
    };
  }, [state.camera_connected]);

  const startCamera = useCallback(async () => {
    if (startingRef.current || streamRef.current) return;
    startingRef.current = true;
    const session = ++sessionRef.current;
    setState((current) => ({
      ...current,
      status: "starting",
      camera_connected: false,
      error: null,
    }));

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("This browser does not support laptop camera access. Use HTTPS in Chrome or Edge.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (session !== sessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Camera preview could not be initialized.");
      video.srcObject = stream;
      await video.play();

      const [tf] = await Promise.all([
        import("@tensorflow/tfjs-core"),
        import("@tensorflow/tfjs-backend-webgl"),
        import("@tensorflow/tfjs-backend-cpu"),
      ]);
      let device = "WebGL";
      try {
        if (!await tf.setBackend("webgl")) throw new Error("WebGL backend unavailable.");
      } catch {
        if (!await tf.setBackend("cpu")) throw new Error("TensorFlow.js WebGL and CPU backends are unavailable.");
        device = "CPU";
      }
      await tf.ready();
      const cocoSsd = await import("@tensorflow-models/coco-ssd");
      const model = modelRef.current ?? await cocoSsd.load({ base: "lite_mobilenet_v2" });
      if (session !== sessionRef.current) return;
      modelRef.current = model;
      loopActiveRef.current = true;
      setState((current) => ({
        ...current,
        status: "running",
        model_ready: true,
        camera_connected: true,
        device,
        frame_width: video.videoWidth,
        frame_height: video.videoHeight,
        error: null,
      }));

      let previousInferenceAt = 0;
      const detectFrame = async () => {
        if (!loopActiveRef.current || session !== sessionRef.current) return;
        const currentVideo = videoRef.current;
        const currentModel = modelRef.current;
        if (!currentVideo || !currentModel || currentVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
          window.setTimeout(() => void detectFrame(), 100);
          return;
        }

        try {
          const predictions = await currentModel.detect(currentVideo, 20, 0.5);
          if (!loopActiveRef.current || session !== sessionRef.current) return;
          const now = performance.now();
          const result = toTrackedDetections(predictions, tracksRef.current, nextTrackIdRef, currentVideo.videoWidth, now);
          tracksRef.current = result.tracks;
          detectionsRef.current = result.detections;
          const fps = previousInferenceAt ? 1000 / (now - previousInferenceAt) : 0;
          previousInferenceAt = now;
          if (canvasRef.current) drawPreview(currentVideo, canvasRef.current, result.detections);
          setState((current) => ({
            ...current,
            inference_fps: Math.round(fps * 10) / 10,
            updated_at: new Date().toISOString(),
            detections: result.detections,
            frame_width: currentVideo.videoWidth,
            frame_height: currentVideo.videoHeight,
          }));
        } catch (error) {
          if (loopActiveRef.current && session === sessionRef.current) {
            const message = error instanceof Error ? error.message : "Browser object detection failed.";
            stopCamera();
            setState((current) => ({ ...current, status: "error", error: message }));
          }
          return;
        }
        window.setTimeout(() => void detectFrame(), 160);
      };
      void detectFrame();
    } catch (error) {
      if (session === sessionRef.current) {
        const message = error instanceof Error ? error.message : "Could not start browser vision.";
        stopCamera();
        setState((current) => ({ ...current, status: "error", error: message }));
      }
      throw error;
    } finally {
      startingRef.current = false;
    }
  }, [stopCamera]);

  useEffect(() => () => {
    sessionRef.current += 1;
    loopActiveRef.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    modelRef.current?.dispose();
  }, []);

  const value = useMemo(
    () => ({ state, startCamera, stopCamera, attachCanvas, captureSnapshot }),
    [state, startCamera, stopCamera, attachCanvas, captureSnapshot],
  );

  return (
    <BrowserVisionContext.Provider value={value}>
      <video ref={videoRef} autoPlay muted playsInline className="browser-vision-source" aria-hidden="true" />
      {children}
    </BrowserVisionContext.Provider>
  );
}

export function useBrowserVision(): BrowserVisionContextValue {
  const context = useContext(BrowserVisionContext);
  if (!context) throw new Error("useBrowserVision must be used within BrowserVisionProvider.");
  return context;
}
