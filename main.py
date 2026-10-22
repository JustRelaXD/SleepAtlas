"""Single-process demo server. No web framework, no frontend build at runtime.

    python3 main.py            # http://127.0.0.1:8931  (SLEEPATLAS_PORT to change)

Everything except a hosted model runs locally: upload, scoring, segmentation,
clip cutting, storage, the why-panel and the export. Optional keys are read
from .env; values already set in the environment win.
"""

from __future__ import annotations

import json
import mimetypes
import os
import re
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

from dotenv import load_dotenv

import clips
import pipeline
import segment
import store
from answers import explain

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")
STATIC = ROOT / "static"
MAX_CLIPS = 300
HOST = "127.0.0.1"
PORT = int(os.environ.get("SLEEPATLAS_PORT", "8931"))
SUFFIXES = {".wav", ".flac", ".ogg", ".mp3", ".m4a", ".aac", ".opus", ".webm"}
VOICE_TOKEN_URL = "https://api.elevenlabs.io/v1/convai/conversation/token"
VOICE_RATE_LIMIT = 6          # conversations per minute per client
VOICE_HITS: dict[str, list[float]] = {}
VOICE_LOCK = threading.Lock()


def voice_config() -> dict:
    """What the browser may know: never the API key."""
    agent_id = os.environ.get("ELEVENLABS_AGENT_ID", "").strip()
    if not agent_id:
        return {"configured": False, "mode": "none", "agent_id": None, "reason": "no agent id"}
    public = os.environ.get("ELEVENLABS_PUBLIC_AGENT", "").strip().lower() in {"1", "true", "yes"}
    if public:
        return {"configured": True, "mode": "public", "agent_id": agent_id}
    if os.environ.get("ELEVENLABS_API_KEY", "").strip():
        return {"configured": True, "mode": "token", "agent_id": agent_id}
    return {"configured": False, "mode": "none", "agent_id": agent_id,
            "reason": "agent requires authentication but no API key is set"}


def voice_rate_limited(client: str) -> bool:
    now = time.time()
    with VOICE_LOCK:
        hits = [stamp for stamp in VOICE_HITS.get(client, []) if now - stamp < 60]
        if len(hits) >= VOICE_RATE_LIMIT:
            VOICE_HITS[client] = hits
            return True
        hits.append(now)
        VOICE_HITS[client] = hits
    return False


def voice_conversation_token(agent_id: str, api_key: str) -> str:
    """Ask ElevenLabs for a short-lived WebRTC token. The key stays server-side."""
    request = urllib.request.Request(
        f"{VOICE_TOKEN_URL}?agent_id={quote(agent_id)}",
        headers={"xi-api-key": api_key, "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=10) as response:
        body = json.loads(response.read().decode())
    token = body.get("token")
    if not token:
        raise ValueError("no token in the ElevenLabs response")
    return str(token)


def dashboard_bootstrap(case_id: str | None) -> dict:
    """Everything the workspace paints with, in one payload.

    This is inlined into `/dashboard` so the first frame is the patient list —
    no empty roster, no drop zone, no second request before content appears.
    A `?case=` link opens that night directly; without one the workspace waits
    for a deliberate choice instead of dropping the reader into a patient.
    The shape matches what `/api/patients` and `/api/patients/{id}` return.
    """
    patients = store.list_patients()
    patient = None
    case = None

    if case_id:
        case = store.get_case(case_id)
        if case and case.get("patient_id"):
            patient = store.get_patient(case["patient_id"])

    detail = None
    if patient:
        detail = {
            "patient": patient,
            "nights": store.nights_for(patient["id"]),
            "hours": store.hour_profile(patient["id"]),
        }

    return {"patients": patients, "patient": detail, "caseData": case}


def process_case(case_id: str, source: Path) -> None:
    try:
        analysis = pipeline.analyse(source)
        events = segment.build_events(analysis)
        for event in events[:MAX_CLIPS]:
            name = f"{case_id}_{event['id']}.wav"
            try:
                clips.cut(source, event["start_s"], event["end_s"], store.CLIPS / name)
                event["clip"] = name
            except Exception:
                event["clip"] = None
        store.finish_case(
            case_id,
            round(analysis["duration_s"], 2),
            [round(float(v), 3) for v in analysis["peaks"]],
            analysis["peak_step_s"],
            events,
            segment.DEFAULT_THRESHOLDS,
        )
    except Exception as exc:  # surfaced in the UI instead of crashing the thread
        store.fail_case(case_id, f"{type(exc).__name__}: {exc}")


class Handler(BaseHTTPRequestHandler):
    server_version = "SleepAtlas/0.1"

    def log_message(self, fmt: str, *args) -> None:
        print(f"  {self.address_string()} {fmt % args}")

    # ---- helpers ---------------------------------------------------------
    def _send(self, status: int, payload: bytes, ctype: str,
              extra: dict | None = None, cache: str = "no-store") -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", cache)
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def _json(self, data, status: int = 200) -> None:
        self._send(status, json.dumps(data).encode(), "application/json")

    def _error(self, status: int, message: str) -> None:
        self._json({"error": message}, status)

    def _body(self) -> bytes:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return b""
        return self.rfile.read(length)

    def _file(self, path: Path, cache: str = "no-store") -> None:
        if not path.is_file():
            self._error(404, "not found")
            return
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.suffix == ".wav":
            ctype = "audio/wav"
        self._send(200, path.read_bytes(), ctype, cache=cache)

    def _safe(self, name: str) -> str:
        return Path(unquote(name)).name

    # ---- routes ----------------------------------------------------------
    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            # The hero page is plain HTML so the first paint carries no bundle.
            landing = STATIC / "landing.html"
            self._file(landing if landing.is_file() else STATIC / "app" / "index.html")
            return
        if path in ("/dashboard", "/dashboard/"):
            app = STATIC / "app" / "index.html"
            if not app.is_file():
                self._file(STATIC / "index.html")
                return
            requested = (parse_qs(urlparse(self.path).query).get("case") or [None])[0]
            case_id = requested if requested and re.fullmatch(r"[0-9a-f]{8}", requested) else None
            html = app.read_text(encoding="utf-8")
            try:
                payload = json.dumps(dashboard_bootstrap(case_id), separators=(",", ":"))
                # A payload containing "</script>" would close the inline block.
                payload = payload.replace("<", "\u003c")
            except Exception:
                payload = "null"  # the client falls back to its own boot request
            html = html.replace(
                "</head>",
                f"<script>window.__SLEEPATLAS_BOOT__={payload}</script>\n</head>",
                1,
            )
            self._send(200, html.encode("utf-8"), "text/html; charset=utf-8")
            return
        if path in ("/classic", "/classic/"):
            self._file(STATIC / "index.html")
            return
        if path in ("/m", "/mobile"):
            self._file(STATIC / "mobile.html")
            return
        if path == "/favicon.ico":
            self._send(204, b"", "image/x-icon")
            return
        if path.startswith("/static/"):
            # nested paths matter now that the built app lives in static/app/assets
            target = (STATIC / unquote(path[len("/static/"):])).resolve()
            root = STATIC.resolve()
            if target != root and root not in target.parents:
                self._error(404, "not found")
                return
            # Vite writes content-hashed names for the bundle, so those can be
            # cached hard; everything else stays fresh for local edits.
            hashed = "/assets/" in path and target.suffix in {".js", ".css", ".woff2"}
            cache = "public, max-age=31536000, immutable" if hashed else "no-store"
            self._file(target, cache)
            return
        if path.startswith("/clips/"):
            self._file(store.CLIPS / self._safe(path[len("/clips/"):]))
            return
        if path.startswith("/audio/"):
            case_id = self._safe(path[len("/audio/"):])
            found = sorted(store.UPLOADS.glob(f"{case_id}.*"))
            self._file(found[0]) if found else self._error(404, "no such recording")
            return
        if path == "/api/health":
            self._json({"ok": True, "model": str(pipeline.MODEL_PATH.name),
                        "lanes": pipeline.INTEREST})
            return
        if path == "/api/cases":
            patient = (parse_qs(urlparse(self.path).query).get("patient") or [None])[0]
            self._json({"cases": store.list_cases(patient)})
            return
        if path == "/api/patients":
            self._json({"patients": store.list_patients()})
            return
        if path == "/api/voice/config":
            self._json(voice_config())
            return

        match = re.fullmatch(r"/api/patients/([A-Za-z0-9_-]{1,24})", path)
        if match:
            patient = store.get_patient(match.group(1))
            if not patient:
                self._error(404, "no such patient")
                return
            self._json({"patient": patient,
                        "nights": store.nights_for(match.group(1)),
                        "hours": store.hour_profile(match.group(1))})
            return

        match = re.fullmatch(r"/api/cases/([0-9a-f]{8})", path)
        if match:
            case = store.get_case(match.group(1))
            self._json(case) if case else self._error(404, "no such case")
            return

        match = re.fullmatch(r"/api/cases/([0-9a-f]{8})/export", path)
        if match:
            case = store.get_case(match.group(1))
            if not case:
                self._error(404, "no such case")
                return
            payload = json.dumps(case, indent=2).encode()
            name = Path(case["filename"]).stem + "-report.json"
            self._send(200, payload, "application/json",
                       {"Content-Disposition": f'attachment; filename="{name}"'})
            return

        self._error(404, "not found")

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path, query = parsed.path, parse_qs(parsed.query)

        if path == "/api/cases":
            name = self._safe((query.get("name") or ["recording.wav"])[0])
            suffix = Path(name).suffix.lower()
            if suffix not in SUFFIXES:
                self._error(415, f"unsupported file type: {suffix or 'none'}")
                return
            case_id = uuid.uuid4().hex[:8]
            dest = store.UPLOADS / f"{case_id}{suffix}"
            length = int(self.headers.get("Content-Length") or 0)
            remaining = length
            with open(dest, "wb") as fh:
                while remaining > 0:
                    chunk = self.rfile.read(min(1 << 20, remaining))
                    if not chunk:
                        break
                    fh.write(chunk)
                    remaining -= len(chunk)
            if length <= 0 or dest.stat().st_size <= 44:
                dest.unlink(missing_ok=True)
                self._error(400, "empty upload")
                return
            store.create_case(case_id, name)
            threading.Thread(target=process_case, args=(case_id, dest), daemon=True).start()
            self._json({"id": case_id, "status": "processing"}, 202)
            return

        match = re.fullmatch(r"/api/cases/([0-9a-f]{8})/events/(evt_\d{4,6})/why", path)
        if match:
            case = store.get_case(match.group(1))
            event = store.get_event(*match.groups())
            if not case or not event:
                self._error(404, "no such event")
                return
            self._json(explain(event, case))
            return

        if path == "/api/voice/session":
            config = voice_config()
            agent_id = config.get("agent_id")
            api_key = os.environ.get("ELEVENLABS_API_KEY", "").strip()
            if config["mode"] != "token" or not agent_id or not api_key:
                self._error(503, "voice authentication is not configured")
                return
            if voice_rate_limited(self.client_address[0]):
                self._error(429, "too many voice sessions; try again in a minute")
                return
            try:
                token = voice_conversation_token(str(agent_id), api_key)
            except (urllib.error.URLError, ValueError, TimeoutError):
                self._error(502, "could not create a voice session token")
                return
            self._json({"conversation_token": token})
            return

        match = re.fullmatch(r"/api/cases/([0-9a-f]{8})/events/(evt_\d{4,6})/review", path)
        if match:
            try:
                body = json.loads(self._body() or b"{}")
            except json.JSONDecodeError:
                self._error(400, "bad json")
                return
            verdict = str(body.get("verdict", "")).strip().lower()
            if verdict not in {"agree", "disagree"}:
                self._error(400, "verdict must be agree or disagree")
                return
            if not store.get_event(*match.groups()):
                self._error(404, "no such event")
                return
            saved = store.add_review(*match.groups(), verdict, str(body.get("note", ""))[:500])
            self._json(saved, 201)
            return

        self._error(404, "not found")


def main() -> None:
    store.connect().close()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"SleepAtlas running at http://{HOST}:{PORT}  (ctrl-c to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
