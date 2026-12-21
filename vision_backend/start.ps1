$ErrorActionPreference = "Stop"

$python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    throw "Python environment is missing. Run the installation commands in vision_backend/README.md first."
}

& $python -m uvicorn main:app --app-dir $PSScriptRoot --host 127.0.0.1 --port 8765
