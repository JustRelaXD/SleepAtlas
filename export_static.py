"""Write the demo dataset as static files for the Cloudflare showcase.

The Python server answers these routes from SQLite at request time. For the
static Cloudflare site, the same responses are written into `web/public/` so
Vite copies them into the build. Files use `index.html` names so a directory
URL (for example `/api/cases/76ec6feb`) serves its JSON without a Worker.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import answers
import store

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "web" / "public"


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), "utf-8")


def main() -> None:
    api = PUBLIC / "api"
    if api.exists():
        shutil.rmtree(api)

    patients = store.list_patients()
    write_json(api / "patients" / "index.html", {"patients": patients})
    write_json(api / "health" / "index.html", {"ok": True, "model": "yamnet.onnx"})
    write_json(
        api / "assistant" / "config" / "index.html",
        {"configured": False, "reason": "Static showcase: no assistant backend"},
    )
    write_json(
        api / "voice" / "config" / "index.html",
        {"configured": False, "mode": "none", "agent_id": None, "reason": "Static showcase"},
    )

    cases = []
    for patient in patients:
        patient_id = patient["id"]
        detail = {
            "patient": store.get_patient(patient_id),
            "nights": store.nights_for(patient_id),
            "hours": store.hour_profile(patient_id),
        }
        write_json(api / "patients" / patient_id / "index.html", detail)

        for night in detail["nights"]:
            case_id = night["case_id"]
            case = store.get_case(case_id)
            if not case:
                continue
            cases.append(case)
            case_dir = api / "cases" / case_id
            case_json = json.dumps(case, separators=(",", ":"), ensure_ascii=False)
            (case_dir).mkdir(parents=True, exist_ok=True)
            (case_dir / "index.html").write_text(case_json, "utf-8")
            (case_dir / "export").write_text(case_json, "utf-8")
            whys = {event["id"]: answers.explain(event, case) for event in case["events"]}
            write_json(api / "why" / f"{case_id}.json", whys)

    write_json(api / "cases" / "index.html", {"cases": store.list_cases()})

    clips_src = store.CLIPS
    clips_dst = PUBLIC / "clips"
    if clips_dst.exists():
        shutil.rmtree(clips_dst)
    clips_dst.mkdir(parents=True, exist_ok=True)
    copied = 0
    for clip in sorted(clips_src.glob("*.wav")):
        shutil.copy2(clip, clips_dst / clip.name)
        copied += 1

    print(f"wrote {len(patients)} patients, {len(cases)} cases, {copied} clips to {PUBLIC}")


if __name__ == "__main__":
    main()
