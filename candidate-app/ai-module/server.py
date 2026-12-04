# IntegrityFlow file overview
# Purpose: Local FastAPI endpoints used by Electron.
# How it works: Reports subsystem health and exposes application/USB checks,
# whitelist configuration, process termination, face calibration and
# voice-reference checks.
# Connection: main.py attaches the monitor instances;
# this API is separate from the project central server.
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
import hmac
import re
import os
import json
import time

app = FastAPI()

_FALLBACK_PROTECTED_PROCESSES = {
    "svchost.exe", "explorer.exe", "system", "wininit.exe", "csrss.exe",
    "winlogon.exe", "services.exe", "lsass.exe", "smss.exe", "spoolsv.exe",
    "sihost.exe", "taskhostw.exe", "dwm.exe", "runtimebroker.exe",
    "startmenuexperiencehost.exe", "shellexperiencehost.exe", "searchhost.exe",
    "applicationframehost.exe", "textinputhost.exe", "ctfmon.exe",
    "fontdrvhost.exe", "conhost.exe", "dllhost.exe", "wmiprvse.exe", "audiodg.exe"
}
_SAFE_PROCESS_NAME_RE = re.compile(r"^[A-Za-z0-9._ -]{1,128}$")

@app.middleware("http")
async def require_local_ipc_secret(request: Request, call_next):
    expected = os.environ.get("INTEGRITYFLOW_IPC_SECRET", "").strip()
    if expected:
        provided = request.headers.get("x-integrityflow-ipc-token", "")
        if not provided or not hmac.compare_digest(provided, expected):
            return JSONResponse(status_code=401, content={"error": "Unauthorized local IPC request"})
    return await call_next(request)

# Function purpose: Reports whether the backend and the required monitoring components are healthy.
@app.get("/health")
def health_check():
    errors = list(globals().get('startup_errors', []))
    if globals().get('alert_delivery_error'):
        errors.append('alert_delivery_error')
    lab = os.environ.get('EXAM_TYPE') == 'physical_lab'
    self_check = os.environ.get('IS_SELF_CHECK', 'false').lower() in ('true', '1')
    if not lab:
        voice = globals().get('voice_monitor')
        voice_enabled = os.environ.get('VOICE_MONITORING_ENABLED', 'false').strip().lower() == 'true'
        if voice_enabled and (voice is None or voice.vad is None or voice.encoder is None):
            errors.append('Voice model not ready. Check the Python dependencies and voice model installation.')
        if voice is not None and getattr(voice, "verification_error", None):
            errors.append(voice.verification_error)
        if voice is not None and getattr(voice, 'capture_error', None):
            errors.append(voice.capture_error)
        if not self_check:
            camera = globals().get('ai_monitor')
            if camera is None or not getattr(camera, 'camera_ready', False) or time.monotonic() - getattr(camera, 'last_frame_at', 0) > 5:
                errors.append('Camera monitoring is unavailable. Close other camera apps and retry the system check.')
            rules = json.loads(os.environ.get('EXAM_RULES', '{}'))
            if camera is not None:
                errors.extend(camera.detector_errors.values())
                if getattr(camera, 'face_landmarker', None) is None and camera.mp_face_mesh is None and camera.face_cascade is None:
                    errors.append('Face detector unavailable. Check the OpenCV installation.')
            if rules.get('detectCellPhone') is not False and (camera is None or camera.ort_session is None):
                errors.append('Object detection model unavailable. Check ai-module/yolo26n.onnx or yolo26n_int8.onnx.')
            if voice is not None and (not voice.running or voice.stream is None or voice.reference_embedding is None):
                errors.append('Voice monitoring unavailable or reference voice missing. Re-record the voice sample.')
            elif voice is not None and time.monotonic() - getattr(voice, 'last_audio_at', 0) > 5:
                errors.append('Microphone stopped delivering audio. Notify your examiner.')
    usb = globals().get('usb_monitor')
    if usb is not None and usb.last_error:
        errors.append(usb.last_error)
    return {'status': 'ok' if not errors else 'degraded', 'instanceId': os.environ.get('AI_INSTANCE_ID'), 'errors': errors}

# Function purpose: Logs the supplied violation payload and echoes it to the API caller.
@app.post("/violation")
def log_violation(payload: dict):
    print("Violation logged:", payload)
    return payload

# Function purpose: Updates permitted applications and related exam enforcement settings.
@app.post("/configure-whitelist")
def configure_whitelist(payload: dict):
    import server
    allowed_apps = payload.get("allowed_apps", [])
    if hasattr(server, 'enforcer') and server.enforcer:
        server.enforcer.set_allowed_apps(allowed_apps)
        return {"success": True, "allowed_count": len(server.enforcer.allowed_apps)}
    return {"success": False, "error": "WhitelistEnforcer not initialized"}

# Function purpose: Returns the current application enforcement check to Electron.
@app.get("/check-apps")
def check_apps():
    import server
    if hasattr(server, 'enforcer') and server.enforcer:
        unauthorized = server.enforcer.check_running_apps()
        return {"unauthorized_apps": unauthorized}
    return {"error": "Application monitor not initialized. Retry the system check."}

# Function purpose: Returns detected removable storage information for the candidate self-check.
@app.get("/check-usb")
def check_usb():
    import server
    if hasattr(server, 'usb_monitor') and server.usb_monitor:
        removable = server.usb_monitor.check_for_existing_removable_drives()
        if server.usb_monitor.last_error:
            return {"error": server.usb_monitor.last_error}
        return {"removable_drives": removable}
    return {"error": "USB monitor not initialized. Retry the system check."}

# Function purpose: Terminates the requested application while preserving protected OS and proctor processes.
@app.post("/kill-app")
def kill_app(payload: dict):
    import psutil
    import subprocess
    import server
    target = payload.get("name")
    if not isinstance(target, str) or not target.strip():
        return {"success": False, "error": "No app name provided"}
    target = target.strip()
    if not _SAFE_PROCESS_NAME_RE.match(target) or "/" in target or "\\" in target:
        return {"success": False, "error": "Invalid process name"}

    target_lower = target.lower()
    enforcer = getattr(server, "enforcer", None)
    safety_list = set(_FALLBACK_PROTECTED_PROCESSES)
    if enforcer is not None and hasattr(enforcer, "SAFETY_LIST"):
        safety_list.update(p.lower() for p in enforcer.SAFETY_LIST)
    if target_lower in safety_list:
        return {"success": False, "error": f"Protected system process '{target}' cannot be terminated"}

    protected_pids = {os.getpid()}
    try:
        parent = psutil.Process(os.getpid()).parent()
        if parent:
            protected_pids.add(parent.pid)
    except Exception:
        pass
    if enforcer is not None and hasattr(enforcer, "get_protected_pids"):
        protected_pids.update(enforcer.get_protected_pids())
    elif enforcer is not None and hasattr(enforcer, "protected_pids"):
        protected_pids.update(enforcer.protected_pids)

    killed = 0
    skipped_protected = False
    access_denied = False
    killed_procs = []
    for proc in psutil.process_iter(['name', 'pid']):
        try:
            if (proc.info.get('name') or '').lower() == target_lower:
                if proc.info.get('pid') in protected_pids:
                    skipped_protected = True
                    continue
                proc.kill()
                killed_procs.append(proc)
                killed += 1
        except psutil.AccessDenied:
            access_denied = True
        except psutil.NoSuchProcess:
            pass

    if skipped_protected and killed == 0:
        return {"success": False, "error": f"Protected proctoring process '{target}' cannot be terminated"}

    # Wait briefly for killed processes to actually exit before returning to self-check
    if killed_procs:
        try:
            psutil.wait_procs(killed_procs, timeout=1.5)
        except Exception:
            pass

    # Check if any non-protected instances of target are still alive
    def _count_remaining():
        cnt = 0
        for p in psutil.process_iter(['name', 'pid']):
            try:
                if (p.info.get('name') or '').lower() == target_lower and p.info.get('pid') not in protected_pids:
                    cnt += 1
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
        return cnt

    remaining = _count_remaining()

    # If processes remain (e.g. UWP/multi-process app or AccessDenied) and no protected PID matched, run taskkill /F /T
    if (remaining > 0 or (killed == 0 and access_denied)) and not skipped_protected:
        try:
            res = subprocess.run(
                ["taskkill", "/F", "/T", "/IM", target],
                capture_output=True,
                timeout=4.0,
                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)
            )
            if res.returncode == 0:
                killed += 1
            time.sleep(0.35)
            remaining = _count_remaining()
        except Exception:
            pass

    if remaining > 0:
        return {
            "success": False,
            "killed": killed,
            "remaining": remaining,
            "error": f"Could not close '{target}' automatically. Please close it manually and click Recheck."
        }

    return {"success": True, "killed": killed, "remaining": 0}

import cv2
import base64
import numpy as np

# Pre-load face and profile cascades for fast alignment detection
_face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
_profile_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_profileface.xml')

# Function purpose: Real-time face detector endpoint used by candidate Self-Check.
@app.post("/detect-face")
def detect_face(payload: dict):
    """
    Real-time face detector endpoint used by candidate Self-Check.
    Returns exact face centroid (normalized 0.0 to 1.0) and bounding box.
    """
    image_b64 = payload.get("image", "")
    if not image_b64:
        return {"detected": False, "count": 0}
    
    try:
        if "," in image_b64:
            image_b64 = image_b64.split(",", 1)[1]
            
        img_bytes = base64.b64decode(image_b64)
        nparr = np.frombuffer(img_bytes, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img is None:
            return {"detected": False, "count": 0}
            
        h, w = img.shape[:2]
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        
        faces = _face_cascade.detectMultiScale(
            gray, 
            scaleFactor=1.15, 
            minNeighbors=3, 
            minSize=(int(w * 0.15), int(h * 0.15))
        )
        
        if len(faces) == 0:
            return {"detected": False, "count": 0}
            
        # Select largest detected face
        primary = max(faces, key=lambda b: b[2] * b[3])
        fx, fy, fw, fh = primary
        
        return {
            "detected": True,
            "count": int(len(faces)),
            "faceCenterX": float((fx + fw / 2.0) / w),
            "faceCenterY": float((fy + fh / 2.0) / h),
            "faceWidth": float(fw / w),
            "faceHeight": float(fh / h)
        }
    except Exception as e:
        return {"detected": False, "count": 0, "error": str(e)}

# Function purpose: Calibrates the candidate's reference voice from recorded audio during Self-Check.
@app.post("/set-reference-voice")
def set_reference_voice(payload: dict):
    """
    Calibrates the candidate's reference voice from recorded audio during Self-Check.
    Accepts base64 audio data (WAV or raw PCM).
    """
    import server
    import os
    from voice_monitor import VoiceMonitor

    audio_b64 = payload.get("audio") or payload.get("audio_base64", "")
    session_id = payload.get("session_id") or os.environ.get("EXAM_SESSION_ID", "default-session")
    
    if not audio_b64:
        return {"success": False, "error": "No audio data provided"}

    try:
        if "," in audio_b64:
            audio_b64 = audio_b64.split(",", 1)[1]
            
        audio_bytes = base64.b64decode(audio_b64)
        
        confirmation = payload.get("confirmation_audio", "")
        confirmation_bytes = base64.b64decode(confirmation.split(",", 1)[-1]) if confirmation else None
        # Use existing VoiceMonitor instance if available on server
        if hasattr(server, 'voice_monitor') and server.voice_monitor:
            result = server.voice_monitor.set_reference_voice(audio_bytes, session_id=session_id, confirmation_audio=confirmation_bytes, microphone_label=payload.get("microphone_label"))
            return result
        else:
            # Create a temporary VoiceMonitor to calibrate and persist embedding to disk
            temp_vm = VoiceMonitor(session_id=session_id, is_self_check=True)
            result = temp_vm.set_reference_voice(audio_bytes, session_id=session_id, confirmation_audio=confirmation_bytes, microphone_label=payload.get("microphone_label"))
            return result
    except Exception as e:
        print(f"[Server Error] /set-reference-voice failed: {e}")
        return {"success": False, "error": str(e)}

# Function purpose: Returns the voice monitor’s readiness and enrollment status.
@app.get("/check-voice")
def check_voice():
    """Returns the calibration status of the reference voice profile."""
    import server
    if hasattr(server, 'voice_monitor') and server.voice_monitor:
        has_ref = server.voice_monitor.reference_embedding is not None
        return {"calibrated": has_ref}
    return {"calibrated": False}



# Function purpose: Returns a recent frame from the existing camera monitor for identity verification.
@app.get("/identity-photo")
def identity_photo():
    import server
    import cv2
    import base64
    monitor = getattr(server, 'ai_monitor', None)
    frame = getattr(monitor, 'latest_identity_frame', None)
    if os.environ.get('EXAM_TYPE') == 'physical_lab' or frame is None or time.monotonic() - getattr(monitor, 'last_frame_at', 0) > 3:
        return {"success": False, "error": "No recent monitoring camera frame is available"}
    ok, encoded = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not ok:
        return {"success": False, "error": "Unable to encode camera frame"}
    return {"success": True, "photoBase64": "data:image/jpeg;base64," + base64.b64encode(encoded).decode('ascii')}
