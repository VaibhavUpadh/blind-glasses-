from __future__ import annotations

import base64
import copy
import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response, StreamingResponse

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("safetrix-vision")

MODEL_NAME = os.getenv("SAFETRIX_YOLO_MODEL", "yolo11n.pt")
CAMERA_INDEX = int(os.getenv("SAFETRIX_CAMERA_INDEX", "0"))
CONFIDENCE_THRESHOLD = float(os.getenv("SAFETRIX_DETECTION_CONFIDENCE", "0.35"))
FRAME_WIDTH = 640
FRAME_HEIGHT = 480
JPEG_QUALITY = 82
DEFAULT_ORIGINS = {
    "https://blind-glasses.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
}
ALLOWED_ORIGINS = {
    origin.strip()
    for origin in os.getenv("SAFETRIX_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
} or DEFAULT_ORIGINS
BOX_COLORS = (
    (85, 215, 209),
    (255, 159, 67),
    (93, 130, 255),
    (255, 92, 114),
    (246, 199, 104),
    (115, 221, 130),
    (202, 132, 255),
    (255, 202, 87),
)


def image_position(center_x: float, frame_width: int) -> str:
    if center_x < frame_width / 3:
        return "left"
    if center_x > frame_width * 2 / 3:
        return "right"
    return "center"


class VisionEngine:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._annotated_jpeg: bytes | None = None
        self._raw_jpeg: bytes | None = None
        self._frame_version = 0
        self._state: dict[str, Any] = {
            "status": "idle",
            "model": MODEL_NAME,
            "model_ready": False,
            "camera_connected": False,
            "device": "unknown",
            "frame_width": 0,
            "frame_height": 0,
            "inference_fps": 0.0,
            "updated_at": None,
            "detections": [],
            "error": None,
        }

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._update_state(status="loading_model", model_ready=False, camera_connected=False, error=None)
        self._thread = threading.Thread(target=self._run, name="safetrix-yolo", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=3)
        if not self._thread or not self._thread.is_alive():
            self._update_state(status="stopped", camera_connected=False)

    def state(self) -> dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._state)

    def frame(self, annotated: bool) -> tuple[bytes | None, int]:
        with self._lock:
            data = self._annotated_jpeg if annotated else self._raw_jpeg
            return data, self._frame_version

    def snapshot(self) -> tuple[bytes | None, dict[str, Any]]:
        with self._lock:
            return self._raw_jpeg, copy.deepcopy(self._state)

    def _update_state(self, **changes: Any) -> None:
        with self._lock:
            self._state.update(changes)

    @staticmethod
    def _open_camera() -> cv2.VideoCapture:
        if os.name == "nt":
            camera = cv2.VideoCapture(CAMERA_INDEX, cv2.CAP_DSHOW)
        else:
            camera = cv2.VideoCapture(CAMERA_INDEX)
        if not camera.isOpened():
            camera.release()
            raise RuntimeError(
                f"Could not open webcam index {CAMERA_INDEX}. Close other camera apps or set SAFETRIX_CAMERA_INDEX."
            )
        camera.set(cv2.CAP_PROP_FRAME_WIDTH, FRAME_WIDTH)
        camera.set(cv2.CAP_PROP_FRAME_HEIGHT, FRAME_HEIGHT)
        camera.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        return camera

    @staticmethod
    def _extract_detections(result: Any, width: int, height: int) -> list[dict[str, Any]]:
        detections: list[dict[str, Any]] = []
        boxes = result.boxes
        if boxes is None or len(boxes) == 0:
            return detections

        coordinates = boxes.xyxy.cpu().numpy()
        confidences = boxes.conf.cpu().numpy()
        classes = boxes.cls.cpu().numpy().astype(int)
        identifiers = boxes.id.cpu().numpy().astype(int) if boxes.id is not None else None
        names = result.names

        for index, (xyxy, confidence, class_id) in enumerate(zip(coordinates, confidences, classes)):
            x1, y1, x2, y2 = (float(value) for value in xyxy)
            center_x = (x1 + x2) / 2
            center_y = (y1 + y2) / 2
            label = names.get(int(class_id), str(class_id)) if isinstance(names, dict) else names[int(class_id)]
            track_id = int(identifiers[index]) if identifiers is not None else None
            detections.append({
                "class_name": str(label),
                "class_id": int(class_id),
                "confidence": round(float(confidence), 4),
                "track_id": track_id,
                "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                "center": [round(center_x / width, 4), round(center_y / height, 4)],
                "image_position": image_position(center_x, width),
            })
        return detections

    @staticmethod
    def _draw_detections(frame: np.ndarray, detections: list[dict[str, Any]]) -> np.ndarray:
        annotated = frame.copy()
        height, width = annotated.shape[:2]
        for detection in detections:
            x1, y1, x2, y2 = (int(value) for value in detection["bbox"])
            color_index = detection["track_id"] if detection["track_id"] is not None else detection["class_id"]
            color = BOX_COLORS[int(color_index) % len(BOX_COLORS)]
            label = f"{detection['class_name']} {detection['confidence'] * 100:.0f}%"
            if detection["track_id"] is not None:
                label += f"  #{detection['track_id']}"
            cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 2)
            (text_width, text_height), baseline = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.52, 1)
            label_top = max(0, y1 - text_height - baseline - 8)
            cv2.rectangle(annotated, (x1, label_top), (min(width - 1, x1 + text_width + 10), y1), color, -1)
            cv2.putText(
                annotated,
                label,
                (x1 + 5, max(text_height + 2, y1 - baseline - 4)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.52,
                (9, 11, 16),
                1,
                cv2.LINE_AA,
            )
        return annotated

    @staticmethod
    def _encode_jpeg(frame: np.ndarray) -> bytes:
        encoded, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
        if not encoded:
            raise RuntimeError("OpenCV could not encode a camera frame.")
        return buffer.tobytes()

    def _run(self) -> None:
        camera: cv2.VideoCapture | None = None
        try:
            self._update_state(status="loading_model", error=None)
            import torch
            from ultralytics import YOLO

            model = YOLO(MODEL_NAME)
            if self._stop.is_set():
                self._update_state(status="stopped", error=None)
                return
            device: str | int = 0 if torch.cuda.is_available() else "cpu"
            camera = self._open_camera()
            self._update_state(
                status="running",
                model_ready=True,
                camera_connected=True,
                device="cuda:0" if device == 0 else "cpu",
                error=None,
            )
            logger.info("Loaded %s on %s and opened camera %s", MODEL_NAME, device, CAMERA_INDEX)
        except Exception as error:
            logger.exception("Could not initialize the local vision engine")
            self._update_state(
                status="unavailable",
                model_ready=False,
                camera_connected=False,
                error=str(error),
            )
            if camera:
                camera.release()
            return

        frame_times: list[float] = []
        try:
            while not self._stop.is_set():
                ok, frame = camera.read()
                if not ok or frame is None:
                    error = f"Webcam index {CAMERA_INDEX} stopped returning frames. Check camera permission and close other camera apps."
                    logger.error(error)
                    self._update_state(status="camera_error", camera_connected=False, error=error)
                    break

                try:
                    results = model.track(
                        frame,
                        persist=True,
                        tracker="bytetrack.yaml",
                        imgsz=640,
                        conf=CONFIDENCE_THRESHOLD,
                        device=device,
                        verbose=False,
                    )
                    result = results[0]
                    height, width = frame.shape[:2]
                    detections = self._extract_detections(result, width, height)
                    annotated = self._draw_detections(frame, detections)
                    raw_jpeg = self._encode_jpeg(frame)
                    annotated_jpeg = self._encode_jpeg(annotated)
                except Exception as error:
                    logger.exception("YOLO inference failed; stopping the vision worker")
                    self._update_state(status="inference_error", camera_connected=False, error=str(error))
                    break

                now = time.monotonic()
                frame_times.append(now)
                frame_times = [stamp for stamp in frame_times if now - stamp <= 2.0]
                fps = len(frame_times) / max(now - frame_times[0], 1.0 / 30.0) if len(frame_times) > 1 else 0.0
                updated_at = datetime.now(timezone.utc).isoformat()
                with self._lock:
                    self._raw_jpeg = raw_jpeg
                    self._annotated_jpeg = annotated_jpeg
                    self._frame_version += 1
                    self._state.update(
                        status="running",
                        model_ready=True,
                        camera_connected=True,
                        frame_width=width,
                        frame_height=height,
                        inference_fps=round(fps, 1),
                        updated_at=updated_at,
                        detections=detections,
                        error=None,
                    )
        finally:
            camera.release()
            if self._state["status"] == "running":
                self._update_state(status="stopped", camera_connected=False)


engine = VisionEngine()


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    engine.stop()


app = FastAPI(title="SAFETRIX Local Vision", version="1.0.0", lifespan=lifespan)


def cors_headers(origin: str) -> dict[str, str]:
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Cache-Control",
        "Access-Control-Allow-Private-Network": "true",
        "Access-Control-Max-Age": "600",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Vary": "Origin",
    }


@app.middleware("http")
async def local_network_cors(request: Request, call_next: Any) -> Response:
    origin = request.headers.get("origin")
    if request.method == "OPTIONS":
        if origin not in ALLOWED_ORIGINS:
            return Response(status_code=403)
        requested_method = request.headers.get("access-control-request-method", "GET").upper()
        if requested_method not in {"GET", "HEAD", "POST"}:
            return Response(status_code=405, headers=cors_headers(origin))
        return Response(status_code=204, headers=cors_headers(origin))
    if request.method == "POST" and origin is not None and origin not in ALLOWED_ORIGINS:
        return Response(status_code=403)

    response = await call_next(request)
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    response.headers["Cache-Control"] = "no-store"
    if origin in ALLOWED_ORIGINS:
        for name, value in cors_headers(origin).items():
            response.headers[name] = value
    return response


@app.get("/api/vision/health")
def health() -> dict[str, Any]:
    return engine.state()


@app.get("/api/vision/state")
def state() -> dict[str, Any]:
    return engine.state()


@app.post("/api/vision/start")
def start() -> dict[str, Any]:
    engine.start()
    return engine.state()


@app.post("/api/vision/stop")
def stop() -> dict[str, Any]:
    engine.stop()
    return engine.state()


@app.get("/api/vision/frame.jpg")
def frame() -> Response:
    jpeg, _ = engine.frame(annotated=True)
    if jpeg is None:
        raise HTTPException(status_code=503, detail=engine.state()["error"] or "Camera is starting; no frame is ready.")
    return Response(jpeg, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.get("/api/vision/snapshot")
def snapshot() -> dict[str, Any]:
    jpeg, state_data = engine.snapshot()
    if jpeg is None:
        raise HTTPException(status_code=503, detail=state_data["error"] or "Camera is starting; no frame is ready.")
    return {
        "image_data_url": f"data:image/jpeg;base64,{base64.b64encode(jpeg).decode('ascii')}",
        "captured_at": state_data["updated_at"],
        "detections": state_data["detections"],
    }


@app.get("/api/vision/stream.mjpg")
def stream() -> StreamingResponse:
    jpeg, _ = engine.frame(annotated=True)
    if jpeg is None:
        raise HTTPException(status_code=503, detail=engine.state()["error"] or "Camera is starting; no frame is ready.")

    def frames():
        last_version = -1
        while not engine._stop.is_set():
            current, version = engine.frame(annotated=True)
            if current is None:
                time.sleep(0.05)
                continue
            if version != last_version:
                yield b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: " + str(len(current)).encode("ascii") + b"\r\n\r\n" + current + b"\r\n"
                last_version = version
            time.sleep(0.01)

    return StreamingResponse(
        frames(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
