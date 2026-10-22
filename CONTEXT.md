# Project context

Reference material on the project: what it is, why it's framed this way, what it can and cannot do, and the numbers we can defend. Pull whatever is useful.

**This file describes the conservative variant** — no percentages of any kind. A clinician-facing variant that permits quantified risk (shown to the PHC worker only, never the patient) is in `CONTEXT_CLINICIAN.md`.

---

## What we're building

A review tool for Primary Health Centres that takes a long audio recording — typically overnight, from a phone — and finds the respiratory and sleep-related sounds in it: coughs, snores, breathing, gasps, and speech. Each detected event is timestamped, cut into a short playable clip, and shown on a timeline with a confidence score.

A health worker can then interrogate any finding. Asking *"why was this flagged?"* returns the actual evidence: the clip, the model's score, the threshold it crossed, and when it happened. They can disagree, and that disagreement is logged.

The system observes and presents. The clinical decision stays with the worker.

---

## The problem it addresses

- A patient with a night cough produces hours of audio. A health worker has minutes.
- Recordings are either never made, or made and never listened to.
- Nobody can review eight hours of audio, so the useful moments are lost inside it.
- The information exists. The review capacity doesn't.

---

## The core argument

Detection is a largely solved problem. **Trust and review are not.**

A model that guesses a diagnosis invites scepticism and, in a clinic, deserves it. A tool that says *"here are 38 coughs, here is the loudest one, here is the evidence, you decide"* is defensible today with off-the-shelf models and no patient data.

So the project deliberately splits the work:

| The machine does | The human does |
|---|---|
| Finding events, timing them, cutting clips | Deciding what they mean |
| Reporting confidence and audio quality | Judging whether the recording is trustworthy |
| Surfacing unexpected or unclassifiable sounds | Interpreting them in context |
| Answering "why?" from stored evidence | Accepting or rejecting the finding |

---

## What it does not do

Stated plainly, because this is the part that makes everything else credible:

- It does not diagnose anything.
- It does not produce a probability of any condition. There is no validated model behind such a number, so none is shown.
- A quiet night is not a healthy night. Absence of detected sound is not absence of disease.
- Snoring is not apnea. Silence is not apnea.
- It cannot separate sleep talking from a television or another person in the room.
- It cannot detect crackles, stridor or rhonchi — the underlying model has no such classes.
- It has not been validated on patients.

---

## How it works

```
Phone recording (hours)
        ↓
Event detection         YAMNet, a frame score every 0.48 s across 521 sound classes
        ↓
Segmentation            threshold → smoothing → merging → padding   (logic we wrote)
        ↓
Clip extraction         short WAVs with timestamps and confidence
        ↓
Review dashboard        timeline, one-click playback, audio-quality flags
        ↓
"Why?" panel            answers built from the stored evidence record
        ↓
Health worker decides   refer / review / discharge, with dissent logged
```

The segmentation step is the part no pretrained model provides. Models emit a score per frame; turning that into clean start and end times — with per-class thresholds, gap merging, minimum durations and context padding — is ordinary signal processing that we own.

---

## What a result looks like

```
Night 2 · 7h 12m · 41 events · quality: good

  Cough        38   (night 1: 11)   ▲ 3.4×
  Snoring      1h 20m · gasps at 02:14, 03:47
  Speech       6 clips
  Unclassified 3 clips — we don't know what these are

  Possible explanations to consider
  • Night cough is associated with viral URTI, asthma,
    post-nasal drip, reflux, and with TB when cough lasts
    two weeks or more alongside fever or weight loss.
  • Also consistent with: ordinary snoring, or a noisy household.

  This recording cannot diagnose any of these.
```

Two details carry a lot of the design:

**Comparison is within-patient.** "38 coughs tonight" means little alone; "38 against 11 last night" is what a worker can act on.

**Unclassified events are shown, not hidden.** Non-silent stretches where no class clears its threshold are surfaced as *"we don't know what this is — listen."* It is the most honest thing the system can offer, and often the most useful.

---

## The interrogation layer

> **Worker:** Why was a cough flagged at 02:14?
> **System:** 1.4 s cough event, confidence 0.81, against a threshold of 0.30. One of 38 tonight, against 11 on night 1. Clip attached. `[evt_0142]`
>
> **Worker:** Could it be reflux?
> **System:** Possibly. Night cough is associated with reflux, viral URTI, asthma, post-nasal drip, and TB where cough has lasted two weeks or more. Audio cannot separate these. `[mapping M4]`
>
> **Worker:** *[disagree — "that's the ceiling fan"]* → logged, and it appears in the exported report.

Every answer traces to a stored record. The pattern-to-explanation mapping is a fixed, cited table written by us — not generated by the language model. This is deliberate: a cited association can be defended; an invented percentage cannot.

---

## Measured numbers

These are the only figures we can stand behind. Everything else in this document is a design decision.

| What | Value | How it was obtained |
|---|---|---|
| Model size | 16 MB | YAMNet ONNX |
| Frame resolution | one score every 0.48 s | model output |
| Supported classes | 521 | official class map |
| Throughput (10 s chunks) | **230× realtime** | measured on 2 vCPU |
| Throughput (whole file) | 7.2× | measured on the same machine |
| Test environment | 837 MB RAM, 2 vCPU | deliberately weak hardware |
| Example detection | snore at 0.989 confidence, localised within 0.48 s | measured on a real clip |

Practical upshot: an eight-hour recording processes in about two minutes on an ordinary laptop, *provided the audio is processed in chunks* — whole-file inference is roughly thirty times slower, which is why chunking is in the design.

**Avoid quoting any accuracy, sensitivity or specificity figure.** None has been measured, and any number presented as if it had would be false.

---

## Constraints we're working within

- Roughly 36 hours of build time, small team.
- CPU only. No GPU, and no local language model — the demo machine can't run one.
- No patient audio, no ethics approval, no clinical partner dataset.
- No digital stethoscope, so stethoscope-based respiratory analysis is out of scope.
- Audio processing runs locally; only the conversational layer uses a hosted model, and it receives text records — never audio.

These constraints are why the project is framed around review rather than diagnosis. A validated screening claim needs prospective patient data, a microbiological reference standard and a pre-registered operating point. None is available in a weekend.

---

## Why not simply predict a disease

Worth having an answer ready, because it's the obvious question.

- **Audio alone is weak evidence for any single condition.** Cough and snoring are shared across many diseases.
- **Public datasets don't transfer cleanly.** Detection models are trained on YouTube audio and stethoscope recordings; a clinic room is neither.
- **Probabilities need validation.** A number like "72% likely apnea" requires a model evaluated against polysomnography in the target population. No such model is publicly available for this use.
- **The clinical act belongs to a clinician.** A tool that quietly assumes it is one will be rejected by the people it's meant to help.

The honest alternative is what we built: reduce the listening burden, present the evidence, and let the trained person decide.

---

## Technology

| Layer | Choice | Reason |
|---|---|---|
| Sound detection | YAMNet (ONNX) | 16 MB, CPU-only, frame-level scores across 521 classes |
| Inference runtime | onnxruntime | no TensorFlow dependency |
| Segmentation | our own logic | no pretrained model outputs clean event boundaries |
| Backend | Python + FastAPI | small and typed |
| Storage | SQLite | events, clips, reviews, audit log |
| Frontend | web, single page | no native app needed |
| Chat layer | hosted model | the demo machine can't run one locally |
| Audio I/O | soundfile, ffmpeg | clip export and browser playback |

---

## What the demo shows

1. Open a night recording — the waveform loads and the events are already detected.
2. Point at the cough lane: 38 tonight, 11 the night before. Play one clip.
3. Ask *"why was this flagged?"* — the evidence appears.
4. Ask *"what else could it be?"* — cited alternatives, including the unremarkable ones.
5. Disagree, type a reason, show it in the exported report.
6. Close on the sentence that defines the project: *it found the sounds; the clinician makes the call.*

---

## Glossary

- **PHC** — Primary Health Centre; first point of contact in the public health system.
- **Triage** — sorting patients by urgency, not diagnosing them.
- **Event** — a detected sound with a start time, end time and confidence.
- **Segmentation** — converting per-frame model scores into those start and end times.
- **YAMNet** — a small pretrained audio classifier from Google, trained on AudioSet, emitting 521 class scores per frame.
- **AudioSet** — a large labelled collection of YouTube audio used to train general sound models.
- **Apnea** — a pause in breathing during sleep; diagnosed with a sleep study, not with audio.
- **Polysomnography (PSG)** — the clinical sleep study used as the reference standard for apnea.
- **STOP-Bang** — a validated questionnaire for estimating sleep-apnea risk. A questionnaire, not an audio test.

---

## Sources

- YAMNet and AudioSet — TensorFlow Models / Google Research
- PANNs — Kong et al., IEEE/ACM TASLP, 2020
- SPRSound — Zhang et al., IEEE TBioCAS, 2022
- CODA TB DREAM Challenge — Huddart et al., Scientific Data, 2024
- Cough monitoring in TB — Huddart et al., IJTLD, 2023
- STOP-Bang — Chung et al., Anesthesiology, 2008

Longer evidence trail in `RESEARCH_REPORT.md`; scope decisions and their reasoning in `DECISION_LOG.md`.
