# Project context — clinician-facing variant

Same project as `CONTEXT.md`, with one deliberate difference: the interface shown to a **PHC worker** may display quantified risk, ranked possibilities and percentage values. None of it is shown to the patient.

The separation is by audience, not by honesty. A number that would be irresponsible on a patient's screen is acceptable on a clinician's — **provided it has a provenance**. That rule is the whole basis of this document.

---

## The audience split

| | PHC worker view | Patient view |
|---|---|---|
| Screen | Dashboard, timeline, evidence, numbers | Nothing, or a printed instruction sheet |
| Numbers | Risk percentages, ranked possibilities, confidences | None |
| Wording | "Consistent with", "risk band", "suggested assessment" | "Please discuss with the health worker" |
| Access | Login, session-bound | Not a screen — no route exists |
| Export | Stamped "clinician copy — not a diagnosis" | Plain-language next-step slip only |

There is no patient-facing route in the app. The clinician view is the only view.

---

## Why a percentage is allowed here but not there

Two different objections get confused, and they need separating:

**Objection 1 — "the patient will misinterpret it."** Solved by the audience split. A clinician knows a 30% risk band is not a diagnosis.

**Objection 2 — "the number isn't real."** Not solved by the audience split. If a model was never validated against a reference standard, 72% is a fabricated figure no matter who reads it — and a clinician acting on it is worse than a patient seeing it, because the clinician orders tests.

So the rule in this variant is: **every displayed number carries a visible provenance tag.**

| Tag | Meaning | Example |
|---|---|---|
| `[validated]` | Comes from a published, validated instrument | STOP-Bang risk band |
| `[measured]` | We measured it on this audio | event confidence 0.81 |
| `[reference]` | A published cohort value we compare against | coughs/hour in a TB cohort |
| `[unvalidated]` | A model output with no clinical validation | any disease probability we build ourselves |

`[unvalidated]` numbers are permitted in this variant. They must be visually distinct — dashed border, different colour, explicit label — and they may never appear without it.

---

## What the clinician view may show

**1. Ranked possibilities.** Ordered list, not a single answer:

```
Possible explanations              (ranked by strength of association)
  1. Viral URTI / post-nasal drip        common, benign
  2. Asthma                              plausible if wheeze present
  3. Reflux                              nocturnal cough
  4. Tuberculosis                        if cough ≥2 weeks + constitutional symptoms
     ↑ requires sputum Xpert/CBNAST — audio cannot assess this
```

**2. Questionnaire-derived risk — the one genuinely validated percentage on the screen.**

STOP-Bang is a published instrument, so its output can be shown as a real risk band rather than an invented probability.

- Score ≥3 → high risk of moderate-to-severe OSA.
- Published sensitivity at that threshold: 84% (AHI >5), 93% (AHI >15), 100% (AHI >30) — with modest specificity. **[validated publisher]**
- It is a questionnaire. It is not derived from the audio, and the interface must say so on the same line.

**3. Reference comparison from published cohorts.**

The TB cough-monitoring cohort (565 participants, 5 countries) reported median cough rates of roughly 12/hour for microbiologically confirmed TB and 6/hour for TB-negative participants on day one, converging by day 14. **[reference]**

That supports a display like *"38 coughs/hour, above the published range for this population"* — a comparison, not a prediction. It does not support *"therefore TB."*

**4. Event confidence.** What the detector scored, per event. `[measured]` This is a statement about the model, not about the patient.

**5. Deviation from this patient's own baseline.** "3.4× last night" — measured, and the most clinically usable number on the screen.

**6. Any disease probability we train ourselves.** Permitted, tagged `[unvalidated]`, with the training data, sample size and validation status shown alongside. If we have no validation, the label says so.

---

## What still must not happen

- A percentage with no tag. If the provenance is unknown, the number doesn't render.
- A single top answer with no alternatives. Ranked list always, with at least one benign explanation.
- "Diagnosis" as a field label. The strongest wording used is **"Suggested assessment (unvalidated)"** — see below.
- A number that isn't reproducible: every displayed figure has a stored record, a model version and, where relevant, a citation.
- Numbers on any exported patient slip.

---

## On "allowing diagnosis"

Three different things get called this. They carry very different risks:

| Wording | What it claims | Risk | Verdict |
|---|---|---|---|
| "Possible explanations" | These are associated with what we observed | Low — it's a literature summary | Safe, already in `CONTEXT.md` |
| "Suggested assessment (unvalidated)" | Our system leans toward X, without validation | Medium — a clinician may anchor on it | Acceptable with the label, on the clinician screen only |
| "Diagnosis: X" | This patient has X | High — false precision, and it is a regulated claim | Avoid. It is the sentence that turns a demo into a device |

The middle option is what "allow diagnosis" can mean in practice, and it is what this variant permits. The third is a regulatory and clinical claim we cannot make, and no interface design fixes that — a diagnosis label is the dividing line between software and a medical device in most jurisdictions.

---

## Interface rules for the clinician view

- Disclaimer sits at the **top** of the result, not the footer.
- Every number renders with its tag inline, not in a tooltip nobody opens.
- `[unvalidated]` figures are visually distinct from `[validated]` ones — different colour, dashed border, larger label.
- The evidence record is one click from every number: clip, score, threshold, model version.
- Dissent is a first-class button. "Disagree" plus a reason is logged and exported.
- The export is stamped **"clinician copy — screening support, not a diagnosis"** on every page.

---

## What the worker sees, in full

```
Case 003 · Night 2 · 7h 12m · 41 events · quality: good
────────────────────────────────────────────────────────────────
SUGGESTED ASSESSMENT (UNVALIDATED)   ⚠ not a diagnosis
Respiratory symptom burden is elevated. Ranked possibilities below.

  cough rate        38/h  [measured]
                    day 1: 11/h  →  3.4× patient's own baseline  [measured]
                    published TB-cohort median: ~12/h  [reference]

  STOP-Bang         4 / 8  → high risk band for moderate-severe OSA  [validated]
                    questionnaire only — not derived from this audio

Possible explanations (ranked)
  1. Viral URTI / post-nasal drip
  2. Asthma — supported if wheeze present
  3. Reflux
  4. Tuberculosis — requires sputum Xpert/CBNAST; audio cannot assess

Evidence: 38 clips · 3 unclassified events · noise floor −52 dB
Existing record: 2 prior visits
```

Note what makes this defensible: the numbers are labelled by where they came from, the one validated figure is a questionnaire, and the TB line refuses to be a prediction.

---

## Data handling in this variant

Showing more to the clinician means storing more, so:

- Every displayed percentage is written to the audit log with its tag, model version and, where applicable, citation.
- No patient identifiers in filenames or on screen — case IDs only.
- The clinician view requires a session; there is no public route and no patient route.
- Audio and event detection stay on the machine. Only text records go to a hosted model, and never audio.

---

## What this variant does not change

- No clinical validation exists. Tagging a number `[unvalidated]` is honest, not validating.
- The demo still uses our own recordings or public audio, not patients.
- The audio pipeline is unchanged: YAMNet, 0.48 s frames, chunked at 10 s, 230× realtime on 2 vCPU.
- The limits on what can be detected are unchanged — no crackle, stridor or rhonchi; sleep talking indistinguishable from a television.

---

## One-line summary for the deck

> Numbers are shown to the health worker and never to the patient — and every number says where it came from, including when the answer is "an unvalidated model".
