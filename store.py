"""SQLite storage: cases, events, and the worker's agreement/disagreement."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
CLIPS = DATA / "clips"
UPLOADS = DATA / "uploads"
DB_PATH = DATA / "sleepatlas.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS patients (
    id          TEXT PRIMARY KEY,
    label       TEXT NOT NULL,
    age         INTEGER,
    sex         TEXT,
    phc         TEXT,
    referred    TEXT,
    note        TEXT,
    village     TEXT,
    history     TEXT,
    is_demo     INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cases (
    id          TEXT PRIMARY KEY,
    filename    TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    duration_s  REAL,
    status      TEXT NOT NULL,
    error       TEXT,
    peaks       TEXT,
    peak_step_s REAL,
    thresholds  TEXT,
    patient_id  TEXT,
    recorded_on TEXT
);
CREATE TABLE IF NOT EXISTS events (
    case_id     TEXT NOT NULL,
    id          TEXT NOT NULL,
    label       TEXT NOT NULL,
    start_s     REAL NOT NULL,
    end_s       REAL NOT NULL,
    peak        REAL NOT NULL,
    mean        REAL NOT NULL,
    threshold   REAL NOT NULL,
    clip        TEXT,
    detail      TEXT,
    frames      TEXT,
    PRIMARY KEY (case_id, id)
);
CREATE TABLE IF NOT EXISTS reviews (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id     TEXT NOT NULL,
    event_id    TEXT NOT NULL,
    verdict     TEXT NOT NULL,
    note        TEXT,
    created_at  TEXT NOT NULL
);
"""


def connect() -> sqlite3.Connection:
    DATA.mkdir(parents=True, exist_ok=True)
    CLIPS.mkdir(parents=True, exist_ok=True)
    UPLOADS.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    # cases predate patients; add the columns in place rather than rebuilding
    present = {row["name"] for row in conn.execute("PRAGMA table_info(cases)")}
    for column, ddl in (("patient_id", "TEXT"), ("recorded_on", "TEXT"), ("model", "TEXT")):
        if column not in present:
            conn.execute(f"ALTER TABLE cases ADD COLUMN {column} {ddl}")
    present = {row["name"] for row in conn.execute("PRAGMA table_info(patients)")}
    for column, ddl in (("village", "TEXT"), ("history", "TEXT")):
        if column not in present:
            conn.execute(f"ALTER TABLE patients ADD COLUMN {column} {ddl}")
    return conn


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def create_case(case_id: str, filename: str, patient_id: str | None = None,
                recorded_on: str | None = None) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO cases (id, filename, created_at, status, patient_id, recorded_on) "
            "VALUES (?, ?, ?, 'processing', ?, ?)",
            (case_id, filename, _now(), patient_id, recorded_on),
        )


def fail_case(case_id: str, message: str) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE cases SET status='failed', error=? WHERE id=?", (message, case_id)
        )


def finish_case(case_id: str, duration_s: float, peaks: list[float],
                peak_step_s: float, events: list[dict], thresholds: dict,
                model: str | None = None) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE cases SET status='done', duration_s=?, peaks=?, peak_step_s=?, "
            "thresholds=?, model=COALESCE(?, model) WHERE id=?",
            (duration_s, json.dumps(peaks), peak_step_s, json.dumps(thresholds), model, case_id),
        )
        conn.executemany(
            """INSERT OR REPLACE INTO events
               (case_id, id, label, start_s, end_s, peak, mean, threshold, clip, detail, frames)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                (
                    case_id, e["id"], e["label"], e["start_s"], e["end_s"],
                    e["peak"], e["mean"], e["threshold"], e.get("clip"),
                    e.get("detail"), json.dumps(e.get("frames", [])),
                )
                for e in events
            ],
        )


def get_case(case_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM cases WHERE id=?", (case_id,)).fetchone()
        if row is None:
            return None
        events = conn.execute(
            "SELECT * FROM events WHERE case_id=? ORDER BY start_s, label", (case_id,)
        ).fetchall()
        reviews = conn.execute(
            "SELECT event_id, verdict, note, created_at FROM reviews WHERE case_id=? ORDER BY id",
            (case_id,),
        ).fetchall()
    case = dict(row)
    case["peaks"] = json.loads(case["peaks"] or "[]")
    case["thresholds"] = json.loads(case["thresholds"] or "{}")
    case["events"] = [
        {**dict(e), "frames": json.loads(e["frames"] or "[]")} for e in events
    ]
    case["reviews"] = [dict(r) for r in reviews]
    case["patient"] = get_patient(case["patient_id"]) if case.get("patient_id") else None
    return case


# ---- patients ------------------------------------------------------------

def create_patient(patient_id: str, label: str, age: int | None = None,
                   sex: str | None = None, phc: str | None = None,
                   referred: str | None = None, note: str | None = None,
                   is_demo: bool = True, village: str | None = None,
                   history: str | None = None) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO patients "
            "(id, label, age, sex, phc, referred, note, village, history, is_demo, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (patient_id, label, age, sex, phc, referred, note, village, history,
             int(is_demo), _now()),
        )


def get_patient(patient_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone()
    return dict(row) if row else None


def list_patients() -> list[dict]:
    """Patients with their night count, totals, and a cough sparkline."""
    with connect() as conn:
        rows = conn.execute(
            """SELECT p.*, COUNT(c.id) AS nights, MAX(c.recorded_on) AS last_on,
                      MIN(c.recorded_on) AS first_on
               FROM patients p LEFT JOIN cases c
                 ON c.patient_id = p.id AND c.status = 'done'
               GROUP BY p.id ORDER BY last_on DESC, nights DESC, p.label"""
        ).fetchall()
    out = []
    for row in rows:
        patient = dict(row)
        nights = nights_for(patient["id"])
        patient["sounds"] = sum(n["total"] for n in nights)
        patient["coughs"] = sum(n["coughs"] for n in nights)
        patient["snoring"] = sum(n["counts"].get("Snoring", 0) for n in nights)
        patient["spark"] = [n["coughs"] for n in nights]
        patient["first_on"] = nights[0]["recorded_on"] if nights else None
        patient["last_on"] = nights[-1]["recorded_on"] if nights else None
        out.append(patient)
    return out


HOURS = 9  # sounds are bucketed by hour after the recording starts


def hour_profile(patient_id: str) -> list[dict]:
    """Every night's sounds by hour-of-recording, so the UI can show when they fall."""
    with connect() as conn:
        rows = conn.execute(
            """SELECT e.label, CAST(e.start_s / 3600 AS INT) AS h, COUNT(*) AS n
               FROM cases c JOIN events e ON e.case_id = c.id
               WHERE c.patient_id=? AND c.status='done'
               GROUP BY h, e.label""",
            (patient_id,),
        ).fetchall()
    buckets: list[dict[str, int]] = [{} for _ in range(HOURS)]
    for row in rows:
        h = min(HOURS - 1, max(0, int(row["h"])))
        buckets[h][row["label"]] = row["n"]
    return buckets


def nights_for(patient_id: str) -> list[dict]:
    """One row per recorded night, with per-label counts, oldest first."""
    with connect() as conn:
        cases = conn.execute(
            "SELECT id, filename, recorded_on, duration_s, created_at FROM cases "
            "WHERE patient_id=? AND status='done' ORDER BY recorded_on, created_at",
            (patient_id,),
        ).fetchall()
        counts = conn.execute(
            "SELECT c.id AS case_id, e.label, COUNT(*) AS n FROM cases c "
            "JOIN events e ON e.case_id = c.id WHERE c.patient_id=? "
            "GROUP BY c.id, e.label",
            (patient_id,),
        ).fetchall()
    by_case: dict[str, dict[str, int]] = {}
    for row in counts:
        by_case.setdefault(row["case_id"], {})[row["label"]] = row["n"]
    out = []
    for case in cases:
        labels = by_case.get(case["id"], {})
        out.append({
            "case_id": case["id"],
            "filename": case["filename"],
            "recorded_on": case["recorded_on"],
            "duration_s": case["duration_s"],
            "total": sum(labels.values()),
            "coughs": labels.get("Cough", 0),
            "counts": labels,
        })
    return out


def get_event(case_id: str, event_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM events WHERE case_id=? AND id=?", (case_id, event_id)
        ).fetchone()
    if row is None:
        return None
    event = dict(row)
    event["frames"] = json.loads(event["frames"] or "[]")
    return event


def add_review(case_id: str, event_id: str, verdict: str, note: str = "") -> dict:
    with connect() as conn:
        cur = conn.execute(
            "INSERT INTO reviews (case_id, event_id, verdict, note, created_at) VALUES (?, ?, ?, ?, ?)",
            (case_id, event_id, verdict, note, _now()),
        )
    return {"id": cur.lastrowid, "verdict": verdict, "note": note}


def list_cases(patient_id: str | None = None) -> list[dict]:
    with connect() as conn:
        if patient_id:
            rows = conn.execute(
                "SELECT id, filename, created_at, duration_s, status, patient_id, recorded_on "
                "FROM cases WHERE patient_id=? ORDER BY recorded_on DESC, created_at DESC",
                (patient_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, filename, created_at, duration_s, status, patient_id, recorded_on "
                "FROM cases ORDER BY created_at DESC"
            ).fetchall()
    return [dict(r) for r in rows]
