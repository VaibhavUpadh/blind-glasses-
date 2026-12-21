# Optional SAFETRIX Python vision service

The current website does not require this optional service. Its AI Vision page opens the laptop camera and runs browser-side TensorFlow.js COCO-SSD detection directly. Use this Python/YOLO backend only if you specifically want to run the separate FastAPI service.

This service runs the webcam and YOLO inference on the laptop. It is separate from the ESP32: the ESP32 continues to report its ultrasonic range, and the website displays that single forward measurement separately from camera detections. The server does not open the webcam until you press **Connect local AI** in the website.

## Windows installation

Use 64-bit Python 3.11. From the SAFETRIX repository folder in PowerShell:

```powershell
py -3.11 -m venv .\vision_backend\.venv
.\vision_backend\.venv\Scripts\python.exe -m pip install --upgrade pip
.\vision_backend\.venv\Scripts\python.exe -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
.\vision_backend\.venv\Scripts\python.exe -m pip install -r .\vision_backend\requirements.txt
```

The CPU PyTorch build works on ordinary laptops. If a compatible NVIDIA CUDA setup is already installed, follow the current PyTorch installation selector instead of the CPU-wheel command.
Installing Python packages and downloading the official weights require internet once. After those files are cached, webcam inference runs locally.

## Start

From the repository folder, run:

```powershell
.\vision_backend\start.ps1
```

The service listens only on `127.0.0.1:8765`. On the first **Connect local AI**, Ultralytics downloads its official `yolo11n.pt` model weights into its normal user cache; no model file is included in this repository. Leave this PowerShell window open while using AI Vision.

If PowerShell blocks the script, run the equivalent command directly:

```powershell
.\vision_backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir .\vision_backend --host 127.0.0.1 --port 8765
```

## Test each part

1. **Camera and model:** open SAFETRIX → **AI Vision** → **Connect local AI**. The first run may take time to download and load the model. The annotated preview should show real detections, labels, and confidence values. If the camera is unavailable, close other camera apps and check Windows **Settings → Privacy & security → Camera**. Use `SAFETRIX_CAMERA_INDEX` to select another camera index.
2. **Vision API:** in PowerShell, run `Invoke-RestMethod http://127.0.0.1:8765/api/vision/state`. It reports model, camera, frame, detection, and error state. `http://127.0.0.1:8765/api/vision/stream.mjpg` provides an annotated MJPEG stream when the camera is ready.
3. **ESP32 sensor:** use the existing Hardware page to connect over Wi-Fi, USB, or BLE. For the ESP32 access point, connect the laptop to its SAFETRIX network and check `Invoke-RestMethod http://192.168.4.1/distance`. The dashboard/assistant use the actual active transport reading; a missing or stale value is reported unavailable, never replaced with a sample value.
4. **Microphone:** open **Assistant**, press **Enable “Hey SAFETRIX”** or tap the microphone, grant microphone permission, and ask a question. Tap-to-talk submits the recognized question automatically. Browser speech recognition may require an internet connection and can send audio to the browser provider.
5. **Speaker:** enable **Voice output on**, then ask “What is the distance reported by the sensor?” The response is spoken through the selected browser/system output. During hands-free mode say “stop speaking,” or press the **Stop speaking** button.

If the hosted HTTPS dashboard cannot reach the local service, allow its **Local network access** permission in the browser. The backend permits the SAFETRIX Vercel origin and local development origins; set `SAFETRIX_ALLOWED_ORIGINS` to a comma-separated origin list if your deployment uses a different domain. Do not bind this webcam service to `0.0.0.0` or expose it to the public internet.

## Endpoints and limits

- `GET /api/vision/health` and `GET /api/vision/state`: current health and detections.
- `POST /api/vision/start` and `POST /api/vision/stop`: explicitly start or stop webcam access.
- `GET /api/vision/frame.jpg`: current annotated frame.
- `GET /api/vision/snapshot`: current unannotated frame plus the matching detection state, for an explicitly requested detailed image question.
- `GET /api/vision/stream.mjpg`: annotated multipart video stream.

YOLO11n uses the COCO class set, which includes common classes such as person, chair, dining table, bottle, and car. The standard model does **not** recognize every object (for example, door is not a COCO class). Detections can be wrong or missed. Bounding-box position is only relative to the image. The ultrasonic sensor is one forward range measurement and is not matched to any detected object.

Common scene questions and sensor-distance questions are answered from current local data without an AI-provider call. Detailed visual questions and other cloud-model answers require the server-side `MESH_API_KEY` documented in the root README; the image is sent to that provider only when you request detailed analysis. Speech recognition may itself use the browser's recognition provider. The ESP32 does not run PyTorch or YOLO.

The API is intentionally modular: a future display or compact computer can consume the JSON state and frame endpoints, while the ESP32 remains a separate sensor source.
