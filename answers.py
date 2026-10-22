"""The 'why was this flagged?' layer.

No model is involved: an answer is the event record itself plus a fixed
mapping from label to plain-language explanation. Every answer carries its
own numbers, so a worker can check the claim against the clip.
"""

from __future__ import annotations

LABELS: dict[str, dict] = {
    "Cough": {
        "observed": "A short, sharp burst of sound that the model scores as a cough.",
        "possible": [
            ("Airway irritation", "Smoke, dust, or a dry throat commonly produce isolated coughs."),
            ("Respiratory infection", "Cough is a feature of many infections, TB among them, but the sound alone does not separate them."),
            ("Reflux or post-nasal drip", "Cough that clusters after lying down is often reflux- or drip-related."),
        ],
    },
    "Snoring": {
        "observed": "A low, periodic, rattling sound the model scores as snoring.",
        "possible": [
            ("Nasal or pharyngeal narrowing", "The usual mechanism behind snoring, and worse when lying on the back."),
            ("Sleep position", "Snoring often appears only in certain positions; check the timestamp against how the patient slept."),
            ("Congestion or alcohol", "Both increase upper-airway resistance for the night."),
        ],
    },
    "Breathing": {
        "observed": "Audible breath sounds, loud enough to be picked up from the recording.",
        "possible": [
            ("Normal audible breathing", "Audible breathing is not by itself abnormal, especially at close range."),
            ("Nasal obstruction", "Blocked nose forces mouth breathing, which is louder."),
            ("Increased work of breathing", "Persistently loud or fast breathing is worth a clinical look."),
        ],
    },
    "Wheeze": {
        "observed": "A continuous, high-pitched sound the model scores as wheeze.",
        "possible": [
            ("Bronchospasm", "Asthma and reactive airway disease are the classic causes."),
            ("Airway secretions", "Mucus can produce a wheeze-like sound without bronchospasm."),
            ("Cardiac wheeze", "Fluid overload can sound wheezy; this is a clinician question, not a software one."),
        ],
    },
    "Gasp": {
        "observed": "A sudden intake of breath the model scores as a gasp.",
        "possible": [
            ("Airway obstruction event", "Gasps can accompany apnoea or choking episodes."),
            ("Startle or arousal", "A gasp is also a normal reaction to a sudden noise or dream."),
            ("Recording artefact", "Movement near the microphone can look like a gasp; check the clip."),
        ],
    },
    "Speech": {
        "observed": "Voiced speech, probably the patient or someone in the room.",
        "possible": [
            ("Talking in sleep", "Common and usually harmless."),
            ("Someone else in the room", "Conversation nearby is recorded just as easily as the patient."),
        ],
    },
    "other": {
        "observed": "Sound loud enough to flag, but not matching any of the tracked classes.",
        "possible": [
            ("Household noise", "Doors, vehicles, animals and phones all land here."),
            ("Movement or bed noise", "The microphone rubbing against fabric produces sounds no classifier was trained on."),
            ("A respiratory sound the model does not cover", "This class exists precisely so unknown sounds are not forced into a wrong label."),
        ],
    },
}

LIMITS = [
    "This is a description of a sound, not a diagnosis.",
    "The model was not trained on this patient, this phone, or this room.",
    "A missing event does not mean the sound did not happen; quiet sounds fall below the threshold.",
]

NEXT_STEPS = [
    "Listen to the clip before acting on this.",
    "If the label is wrong, mark 'I disagree' - that is logged against the event.",
    "Compare with what the patient reports; the recording is one source, not the answer.",
]

SOURCES = [
    "YAMNet (AudioSet) class scores - the only measured part of this answer.",
    "RESEARCH_REPORT.md section 6 - clinical use-case context, not clinician-reviewed.",
]


def _clock(seconds: float) -> str:
    """Stored times are seconds into the night; show them the way a clock reads."""
    total = int(round(seconds))
    return f"{total // 3600}:{total % 3600 // 60:02d}:{total % 60:02d}"


def explain(event: dict, case: dict) -> dict:
    """Build the answer for one event, entirely from stored records."""
    label = event["label"]
    detail = event.get("detail") or ""
    mapping = LABELS.get(label, LABELS["other"])
    shown_label = f"{label} ({detail})" if label == "other" and detail else label

    frames = event.get("frames") or []
    headline = (
        f"Flagged as {shown_label} at {_clock(event['start_s'])}–{_clock(event['end_s'])}, "
        f"because the score peaked at {event['peak']:.2f}, above the "
        f"{event['threshold']:.2f} threshold."
    )

    return {
        "headline": headline,
        "evidence": {
            "event_id": event["id"],
            "label": label,
            "detail": detail or None,
            "start_s": event["start_s"],
            "end_s": event["end_s"],
            "duration_s": round(event["end_s"] - event["start_s"], 2),
            "peak_score": event["peak"],
            "mean_score": event["mean"],
            "threshold": event["threshold"],
            "frames_above_threshold": len(frames),
            "clip": event.get("clip"),
            "recording": case.get("filename"),
            "model": case.get("model") or "yamnet-onnx / AudioSet 521 classes",
        },
        "observed": mapping["observed"],
        "possible": [
            {"name": name, "note": note, "status": "unvalidated"}
            for name, note in mapping["possible"]
        ],
        "limits": LIMITS,
        "next_steps": NEXT_STEPS,
        "sources": SOURCES,
        "unvalidated": True,
    }
