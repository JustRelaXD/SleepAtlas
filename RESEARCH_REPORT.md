# AI-Assisted Audio Screening for Primary Healthcare

**Research report and implementation plan for a hackathon prototype**

Prepared: 21 October 2026 · Scope: PHC-level screening support · Status: research, not a medical device

---

## How to read this report

Every material claim is tagged with how it was established:

| Tag | Meaning |
|---|---|
| **[V]** | Verified directly during this research (ran code, read the dataset/model file, checked the repository/API). |
| **[D]** | Documented by a primary source (paper, official repository, dataset card), but not independently reproduced here. |
| **[E]** | My estimate or calculation from documented facts. Treat as approximate. |
| **[U]** | Could not verify. Flagged so you do not build on it. |

A 30-minute smoke test was run in this session on a 2-vCPU, 837 MB Linux container: YAMNet (ONNX) on real ESC-50 cough/sneeze/snore/breathing clips, plus a full event-to-clip extraction. Results are in [Appendix A](#appendix-a--verified-smoke-test). They are the only measurements in this report; all other numbers are quoted from sources.

**Short version of the recommendation:** build the reusable event-detection and clip-review platform, but anchor the clinical claim on **cough-based tuberculosis triage**, not sleep apnea. The audio pipeline works today without training. The apnea story does not survive contact with the available data.

---

## 0. Table of contents

1. [Executive recommendation](#1-executive-recommendation)
2. [Dataset comparison](#2-dataset-comparison)
3. [Pretrained-model comparison](#3-pretrained-model-comparison)
4. [Audio segmentation: methods and verified implementation](#4-audio-segmentation-methods-and-verified-implementation)
5. [Existing projects and related solutions](#5-existing-projects-and-related-solutions)
6. [Clinical use-case comparison](#6-clinical-use-case-comparison)
7. [Recommended system architecture](#7-recommended-system-architecture)
8. [Exact technology stack](#8-exact-technology-stack)
9. [Dataset download and model setup](#9-dataset-download-and-model-setup)
10. [Staged implementation plan](#10-staged-implementation-plan)
11. [Evaluation methodology](#11-evaluation-methodology)
12. [Licensing, privacy and clinical limitations](#12-licensing-privacy-and-clinical-limitations)
13. [Recommended minimum viable demo](#13-recommended-minimum-viable-demo)
14. [Unresolved questions and decisions](#14-unresolved-questions-and-decisions)
15. [Direct answers to the eight questions](#15-direct-answers-to-the-eight-questions)
- [Appendix A — Verified smoke test](#appendix-a--verified-smoke-test)
- [Appendix B — AudioSet class coverage](#appendix-b--audioset-class-coverage)
- [Appendix C — References](#appendix-c--references)

---

## 1. Executive recommendation

**Recommendation in one paragraph.** Build a *cough-capture and TB-triage support tool* for adults attending a PHC with ≥2 weeks of cough. The patient coughs five times into a phone; the app detects and extracts those coughs, shows each clip on a timeline with a confidence score, combines a frozen pretrained audio embedding with routine symptoms, and outputs a **risk band plus the evidence** for a health worker to review — never a diagnosis. The clinical model is a lightweight classifier trained on the open CODA TB DREAM Challenge training set (1,105 participants, 7 countries). The event-detection layer is a general audio model (YAMNet) plus a small segmentation layer that we write; it is reusable for snoring, wheezing, gasping and cough monitoring later.

**Why not sleep apnea as the primary claim.** The audio-event part of the apnea idea is demonstrable, but the *screening* claim is not supportable with what is publicly available:

- The largest open full-night audio + PSG dataset with event labels, PSG-Audio, is **~986 GB**, and I found no released pretrained apnea model. ApneaWhisper (2025) reports frame-level F1 **0.70** and clip-level F1 **0.82** on a 2-class task, has **no external validation**, and I found **no public weights** [D].
- APSAA, the manageable full-night dataset (3.9 GB), has only **32 subjects** and is **non-commercial only** [V].
- Detecting snoring or silence is not detecting apnea. Central apnea can be silent; obstructive apnea can occur without audible snoring. Any claim beyond "review these events" needs prospective validation against PSG.

**Why TB instead.** It is a single, common PHC condition; acquisition is a phone microphone, not a digital stethoscope; there is a large open training set purpose-built for this exact triage question; published challenge results give an honest benchmark; and the WHO target product profile supplies a real acceptance target. The strongest published cough-only model reached **AUROC 0.69–0.74** (55.5% specificity at 80% sensitivity); cough **plus routine clinical data** reached **AUROC 0.78–0.83**, with 73.8% specificity at 80% sensitivity [D]. That is a credible *triage-support* result — not a diagnosis, and still below the WHO 90%/70% target.

**What to build first (smallest credible demo).** YAMNet event extraction → clip export → timeline UI → CODA-trained embedding classifier → symptom form → downloadable review summary. Leave out apnea, AHI estimation, wheeze/crackle stethoscope analysis, real-time streaming, mobile apps, cloud infrastructure and any multi-disease claim.

---

## 2. Dataset comparison

### 2.1 Summary table

Sizes marked **[E]** are calculated from documented per-file formats; download them and check before quoting.

| Dataset | What it contains | Labels | Scale | Timestamps? | Full night? | Physiology? | Recording | Access / format | Licence | Fit for us |
|---|---|---|---|---|---|---|---|---|---|---|
| **AudioSet** | 10 s YouTube clips spanning 632 ontology classes | Clip-level (10 s) human labels; hierarchical ontology | 2,084,320 clips, ~5,800 h [D] | No (clip-level only) | No | No | YouTube audio, mixed quality | CSV of YouTube IDs; audio must be fetched with `yt-dlp`; ~1.1 TB for the full audio [D] | Ontology/annotations CC BY 4.0; underlying videos remain YouTube's | Good for pretraining/embeddings only; too noisy and too large for a hackathon |
| **PSG-Audio** (Korompili et al., 2021) | Full-night PSG + synchronised tracheal and room microphones | Sleep stages (30 s epochs), respiratory events (apnea/hypopnea types), AHI-relevant annotations | 212 polysomnograms in the 2021 descriptor; later releases/ApneaWhisper report 284 patients [D]; ~986 GB across V1–V3 [D] | Events have times; audio continuous | **Yes** | Yes: SpO₂, airflow, thoracic/abdominal effort, ECG, EEG, etc. | Clinical PSG, 48 kHz mic channel | Science Data Bank, time-limited FTP credentials; partial HF mirror exists | CC BY 4.0 per mirror/dataset page [D]; verify on the Science Data Bank record | The right data for apnea research, but storage and training cost kill a short hackathon |
| **APSAA** (2024) | Full-night audio + polygraph | Manually annotated polygraph events (respiratory events; exact label set in the released CSVs), plus SpO₂, flow, effort, snore envelope, pulse | **32 subjects**, 3.9 GB [V]; total hours not stated on the record | Event annotations with times | **Yes** | Yes | Sleep-unit recordings, WAV audio + per-signal CSV | Zenodo, direct download | **Academic / non-commercial only**, no redistribution [V] | Best manageable dataset for an OSA *demo*; too small to train or validate a model |
| **SPRSound** (2022–2025) | Paediatric respiratory sounds from digital stethoscopes | Record-level: Normal / CAS / DAS / CAS&DAS / Poor quality. Event-level: Normal, Rhonchi, Wheeze, Stridor, Coarse Crackle, Fine Crackle, Wheeze+Crackle | 1,949 train + 734 test in 2022; later test sets 871 / 1,704 / 1,309 [D]; repo ~735 MB [V] | **Yes — ms start/end per event** | No | No | Yunting II digital stethoscope, multiple chest sites, ages 1 month–18 years | GitHub, direct clone | **CC BY 4.0** [V] | Best dataset for validating the timestamping/segmentation layer |
| **ICBHI 2017** | Respiratory cycles from 920 recordings | Cycle-level: normal, crackle, wheeze, both | 920 recordings, 126 subjects, 6,898 cycles, 5.5 h [D] | Cycle start/end in annotation files | No | No | Digital stethoscope, multiple sites, children and adults | Official challenge site (TLS certificate expired when checked) [V]; Kaggle mirror available | Check distribution terms; mirrors carry their own licence | Good second respiratory dataset; cycle-level boundaries are coarse |
| **Coswara** | Breathing, cough, vowel and speech recordings + rich metadata | Subject COVID-19 status, symptoms, comorbidities, audio quality | 2,635 subjects, 23,700 recordings, ~65 h [D] | No | No | No (self-report only) | Crowdsourced phone/web, India + abroad | Zenodo / GitHub | **CC BY 4.0** [D] | Useful for cough/breathing embeddings and robustness tests; labels are COVID, not TB |
| **COUGHVID** | Crowdsourced cough recordings, expert annotations | Cough presence/type, expert diagnosis for ~2,000+ recordings, COVID status, demographics | 25,000+ (v3 30,000+) recordings; 2.3 GB zip [V] | No | No | No | Crowdsourced phones, worldwide | Zenodo | **CC BY 4.0** [V] | Good cough corpus; no TB labels, no timestamps |
| **CODA TB DREAM** (2024) | 0.5 s cough clips from adults with ≥2 weeks cough | Microbiologically confirmed TB (Xpert Ultra + culture), symptoms, demographics | 733,756 coughs from 2,143 participants, 7 countries; **training set 1,105 participants** (9,772 solicited + 714,922 longitudinal coughs); test withheld [D] | No — coughs pre-segmented by Hyfe's proprietary detector | No | No (symptoms/labs only) | Android phone, 44.1 kHz, 32-bit float, clinic and community | Synapse project `syn31472953`; free account + identity verification + data-use agreement [D] | Data-use agreement (no redistribution) [D]; paper CC BY 4.0 | **Primary clinical dataset for the recommended build** |
| **ESC-50** | 2,000 environmental clips, 50 classes | Clip-level class | 2,000 × 5 s; ~900 MB repo [V] | No | No | No | Freesound, consumer recordings | GitHub | **CC BY-NC 3.0** [D] | Test fixture only (has coughing, sneezing, snoring, breathing) |
| **DESED** | Domestic sound events | Strong (onset/offset) labels | ~10 h | **Yes** | No | No | Consumer audio | Zenodo | Check (non-commercial) | Useful to unit-test the segmentation code without medical data |

### 2.2 Notes that matter

**AudioSet is a vocabulary, not a clinical dataset.** Its ontology has 632 classes, but only 527 are annotated, and YAMNet exposes 521. It contains `Snoring`, `Cough`, `Sneeze`, `Wheeze`, `Gasp`, `Breathing`, `Snort`, `Sigh`, `Hiccup` and `Throat clearing`, but **no `Crackle`, `Stridor`, `Rhonchi`, teeth grinding or sleep talking** [V, checked against the 521-class map]. The audio is YouTube, so a hospital recording is a domain shift. Use it for generic event detection, not for clinical claims.

**SPRSound is the best timestamped medical dataset for this project.** It gives event-level start/end times in milliseconds across seven respiratory classes, in a permissively licensed repository that clones in one command. It is paediatric and stethoscope-recorded, so it does not directly generalise to adult phone audio — but it is ideal for proving that your segmentation layer finds and cuts the right boundaries.

**PSG-Audio is the dataset everyone cites and nobody finishes downloading.** The full release is roughly a terabyte, delivered through time-limited FTP credentials. The Hugging Face mirror is partial (about 59% of files) and warns that the `Snore` channel is a derived sensor signal, not audio; the microphone is channel 18 at 48 kHz [D]. If you want one overnight recording for a demo, pull a single subject rather than the release.

**APSAA is the pragmatic overnight option.** 32 subjects, 3.9 GB, direct Zenodo download, and it includes SpO₂, airflow, effort and snore envelope, so you can show whether audio events line up with annotated respiratory events. The licence forbids commercial use and redistribution — fine for a hackathon, not for a product.

**The CODA TB dataset is pre-segmented, and that matters.** Hyfe's app did the cough detection; the released files are 0.5 s peak cough clips. You can train a *classifier* on them, but you cannot use them to train or evaluate *your own cough detector*. Your detector needs separate evaluation (a small in-house labelled set, ESC-50 coughs, or a published cough-detection dataset). Say this explicitly in your demo; do not imply the dataset validates your detector.

**Do not quote dataset sizes as fact without a check.** The CODA paper says 733,756 coughs; at 0.5 s × 44.1 kHz × 4 bytes, that is ~65 GB of audio, with the 9,772 solicited training coughs at ~0.9 GB [E]. That arithmetic is the practical reason to download only the solicited training coughs.

---

## 3. Pretrained-model comparison

### 3.1 Summary table

| Model | Task | Trained on | Classes | Temporal output | Input | Weights / code | Licence | CPU feasibility | Fine-tuning needed? |
|---|---|---|---|---|---|---|---|---|---|
| **YAMNet** | Clip tagging with frame scores | AudioSet | 521 | **Frame-level scores every 0.48 s** (0.96 s patches) | 16 kHz mono | TensorFlow Hub / Kaggle / Keras weights; community ONNX export | Apache-2.0 (TF model); ONNX export licence to check | **Excellent** — 16 MB ONNX, ~230× realtime with 10 s chunks on 2 vCPU [V] | No for generic events; yes for clinical accuracy |
| **PANNs CNN14** | Clip tagging | AudioSet | 527 | Clip-level; framewise variants (`DecisionLevelMax/Avg/Att`) available | 32 kHz (16 kHz variant) | Zenodo checkpoints (~327 MB), `panns_inference` | **MIT** [V] | Good (~330 MB, PyTorch) | No for tagging; yes for clinical |
| **PANNs DecisionLevelMax** | Sound event detection | AudioSet | 527 | **Frame-wise** | 32 kHz | Zenodo (~327 MB) | MIT [V] | Good | No for generic SED |
| **AST** | Clip tagging | AudioSet (+ImageNet init) | 527 | Clip-level; sliding window needed | 16 kHz, 10.24 s | GitHub, 0.485 mAP ensemble | **BSD-3-Clause** [V] | Moderate (ViT-base, heavier) | No for tagging; yes for clinical |
| **BEATs** | Clip tagging / embeddings | AudioSet (self-supervised + fine-tune) | 527 | Clip-level; sliding window needed | 16 kHz | GitHub (Microsoft unilm) | **MIT** [V] | Moderate–heavy | No for tagging; yes for clinical |
| **VGGish** | Embeddings | AudioSet | 527 | Frame-level embeddings (0.96 s) | 16 kHz | TF Hub / TF models | Apache-2.0 | Good | No (embeddings only) |
| **Whisper** | Speech recognition / encoder features | 680k h speech | — | Word/segment timestamps (ASR) | 16 kHz | OpenAI | **MIT** [V] | Small models OK; large models slow on CPU | Yes for apnea (see ApneaWhisper) |
| **ApneaWhisper** | Apnea event segmentation | PSG-Audio (284 patients) | OSA/CSA/MSA/hypopnea/normal | **10 ms frame-level** (claimed) | 16 kHz, 20 s clips | **No public weights found** [U] | Paper CC BY-NC 4.0 | Training used 2× A6000 | Yes, and you cannot reproduce it today |
| **WhisperSeg** | Token-based audio segmentation | Speech/voice activity | — | Frame/segment tokens | 16 kHz | Referenced by ApneaWhisper; official repo not confirmed [U] | Unknown | Unknown | Yes |
| **Silero VAD** | Voice activity detection | Speech corpora | Speech/non-speech | Start/end timestamps | 8/16 kHz | pip package + ONNX | **MIT** [V] | Excellent (2 MB) | No |
| **ICBHI AST-SAM** (community) | Respiratory 4-class / binary | ICBHI | Normal/crackle/wheeze/both | Clip-level (cycle) | 16 kHz | Hugging Face model card, MIT [V] | MIT [V] | Moderate | No (but validate) |

**Model sources.** YAMNet: <https://github.com/tensorflow/models/tree/master/research/audioset/yamnet>, paper <https://research.google/pubs/pub45857/>. PANNs: <https://github.com/qiuqiangkong/audioset_tagging_cnn>, paper <https://arxiv.org/abs/1912.10211>. AST: <https://github.com/YuanGongND/ast>, paper <https://arxiv.org/abs/2104.01778>. BEATs: <https://github.com/microsoft/unilm/tree/master/beats>, paper <https://arxiv.org/abs/2212.09058>. ApneaWhisper: <https://pmc.ncbi.nlm.nih.gov/articles/PMC12506788/>. VGGish: <https://github.com/tensorflow/models/tree/master/research/audioset/vggish>. Whisper: <https://github.com/openai/whisper>. Silero VAD: <https://github.com/snakers4/silero-vad>. ICBHI community checkpoint: <https://huggingface.co/Atakanisik/ICBHI-AST-SAM>.

### 3.2 What each model actually gives you

**YAMNet.** MobileNet-v1 depthwise-separable CNN, 3.7 M weights, 69.2 M multiplies per 960 ms frame, balanced mAP 0.306 on the 20,366-clip AudioSet eval set [D]. Its value here is not accuracy; it is that it emits **frame-level scores at 0.48 s hop**, runs on a CPU, and already knows the classes you need. That is the entire basis for "timestamped events without training".

**PANNs.** CNN14 reaches mAP 0.431 on AudioSet; the `DecisionLevelMax` checkpoint is explicitly documented for framewise sound event detection [D]. If YAMNet's class scores are too coarse or too weak, PANNs is the next step up, at the cost of PyTorch and ~330 MB of weights.

**AST / BEATs.** Stronger AudioSet taggers (AST reports 0.485 mAP with an ensemble; BEATs is a strong self-supervised model), but both are clip-level. To get timestamps you slide a window and do exactly the post-processing described in §4. For a hackathon, the extra accuracy rarely justifies the extra weight, and neither is trained on clinical audio.

**Formats, sample rates and offline use.** All four general models expect 16 kHz mono (PANNs also ships a 32 kHz variant); decode with `soundfile` and resample once. WAV, FLAC and OGG are safe; MP3/M4A need `ffmpeg`. After the weights are downloaded, everything runs offline — there is no API call in any part of the recommended stack. CPU memory is modest for YAMNet (16 MB model, well under 1 GB peak) and grows to roughly 1–2 GB for PyTorch-based PANNs/AST/BEATs; I measured only YAMNet [V] and am quoting the rest as [E].

**ApneaWhisper.** Architecturally the most relevant published model: Whisper encoder → convolutional frontend → Transformer encoder/decoder → token-based onset/offset prediction at 10 ms resolution, trained on PSG-Audio room audio. Reported clip-level F1 0.82 (2-class) and frame-level F1 0.70, with OSA recall >65% but CSA frequently confused with normal [D]. The paper states no external validation and does not link code or weights; I could not find a public release [U]. Treat it as evidence that the task is learnable, not as a reusable component.

**Respiratory-specific classifiers.** The ICBHI/SPRSound literature has many small CNNs and AST variants. Community checkpoints exist (e.g., `Atakanisik/ICBHI-AST-SAM` on Hugging Face, MIT), but they are trained on stethoscope audio and report cross-validation on the same small dataset. Use them only after reproducing their split; do not present their numbers as validation on your audio.

### 3.3 Model choice for this project

1. **YAMNet (ONNX)** for the event layer — measured, low-memory, no TensorFlow.
2. **PANNs CNN14 embeddings** as the comparison/upgrade path for the clinical classifier.
3. **BEATs embeddings** only if you have GPU time and want to chase accuracy.
4. **No apnea model** — there is nothing public to run.

---

## 4. Audio segmentation: methods and verified implementation

### 4.1 The methods, in order of complexity

| Method | What it gives | Pretrained? | When to use |
|---|---|---|---|
| Energy / VAD gating | Silence vs activity, coarse boundaries | Silero VAD (MIT) or RMS threshold | Pre-filter long recordings; never sufficient alone for clinical events |
| Frame-level classifier + thresholding | Per-frame class scores | YAMNet, PANNs DecisionLevel | **Default for this project** |
| Sliding-window clip classifier | Window-level scores converted to frames | AST, BEATs, any clip model | When the best model is clip-level |
| Token-based segmentation | Learned onset/offset tokens | WhisperSeg / ApneaWhisper | Research-grade; no usable public checkpoint for our task |
| Dedicated SED model | Frame-wise multi-label output | PANNs SED, DESED CRNN | If you need stronger boundaries and can train/fine-tune |

### 4.2 The segmentation layer you must write

No general model outputs clean events. The model gives a score matrix; the following logic turns it into clips. This is the part of the system you own, and it is where most of the demo quality comes from.

```
scores[frames, classes]  (0.48 s hop for YAMNet)
  → per-class threshold (start 0.3, tune on validation)
  → median filter over 3 frames (remove single-frame spikes)
  → hysteresis: high threshold to start, lower threshold to continue
  → merge segments separated by < merge_gap (0.96 s)
  → drop segments shorter than min_duration (0.48 s)
  → pad start/end by context (0.5 s default; 1.0 s for cough)
  → non-maximum suppression across related classes
  → event table: label, start, end, peak confidence, mean confidence
  → export clips + JSON/CSV
```

Two practical rules:

- **Chunk long recordings.** Whole-file ONNX inference degrades badly: 300 s took 41.6 s (7.2× realtime), while 10 s chunks took 1.31 s for the same audio (229.6× realtime) on the same 2 vCPU [V]. Ten-second chunks are the sweet spot in my measurements.
- **Do not trust a single threshold across classes.** Cough is impulsive and short; snoring is sustained; breathing is periodic. Use per-class thresholds and minimum durations, and show confidence in the UI rather than hiding it.

### 4.3 Verified reference implementation

This is the code that produced [Appendix A](#appendix-a--verified-smoke-test). It is deliberately dependency-light: `onnxruntime`, `numpy`, `soundfile`.

```python
import csv, json, os
import numpy as np
import soundfile as sf
import onnxruntime as ort

FRAME = 0.48  # YAMNet hop

class EventExtractor:
    def __init__(self, model_path, class_map_path):
        self.sess = ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])
        with open(class_map_path) as f:
            self.names = {int(r["index"]): r["display_name"] for r in csv.DictReader(f)}
        self.index = {v: k for k, v in self.names.items()}

    @staticmethod
    def load_16k(path):
        x, sr = sf.read(path, dtype="float32")
        if x.ndim > 1:
            x = x.mean(axis=1)
        n = int(len(x) * 16000 / sr)
        return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype("float32")

    def scores(self, wav):
        # 10 s chunks avoid the O(n^2)-looking slowdown of whole-file inference
        out = []
        step = 10 * 16000
        for i in range(0, len(wav), step):
            chunk = wav[i:i + step]
            if len(chunk) < 16000:
                break
            out.append(self.sess.run(None, {"waveform": chunk})[0])
        return np.concatenate(out, axis=0) if out else np.zeros((0, 521), dtype="float32")

    def events(self, scores, label, thr=0.3, min_dur=0.48, merge_gap=0.96,
               pad=0.5, total=None):
        s = scores[:, self.index[label]]
        on = s >= thr
        segs, i = [], 0
        while i < len(on):
            if not on[i]:
                i += 1
                continue
            j = i
            while j + 1 < len(on) and on[j + 1]:
                j += 1
            segs.append([i * FRAME, (j + 1) * FRAME, float(s[i:j + 1].max())])
            i = j + 1
        merged = []
        for a, b, c in segs:
            if merged and a - merged[-1][1] <= merge_gap:
                merged[-1][1] = b
                merged[-1][2] = max(merged[-1][2], c)
            else:
                merged.append([a, b, c])
        out = []
        for a, b, c in merged:
            if b - a < min_dur:
                continue
            start = max(0.0, a - pad)
            end = min(total, b + pad) if total else b + pad
            out.append({"label": label, "start": round(start, 2),
                        "end": round(end, 2), "peak_confidence": round(c, 3)})
        return out

    def run(self, path, labels=("Cough", "Sneeze", "Snoring", "Breathing", "Wheeze", "Gasp")):
        wav = self.load_16k(path)
        total = len(wav) / 16000
        sc = self.scores(wav)
        evs = [e for lab in labels for e in self.events(sc, lab, total=total)]
        evs.sort(key=lambda e: e["start"])
        return evs

def export_clips(path, events, out_dir):
    wav = EventExtractor.load_16k(path)
    os.makedirs(out_dir, exist_ok=True)
    for k, e in enumerate(events):
        a, b = int(e["start"] * 16000), int(e["end"] * 16000)
        name = f"{k:03d}_{e['label'].lower()}_{e['start']:.1f}-{e['end']:.1f}.wav"
        sf.write(os.path.join(out_dir, name), wav[a:b], 16000)
```

Measured behaviour on a 5 s snoring clip: four events (`Snoring` 0.0–1.5 s at 0.989, `Breathing` 0.0–1.5 s at 0.995, `Snoring` 2.9–4.3 s at 0.45, `Breathing` 2.9–4.8 s at 0.698), four playable WAV clips written [V]. That is the whole "detect → timestamp → extract" chain working without any training.

### 4.4 Handling noise, overlap and silence

- **Silence:** gate with RMS or Silero VAD before the model. On the ESC-50 clips, `Silence` was the top class in several files because the clips include padding [V]; a VAD gate removes that artefact and saves compute.
- **Overlap:** YAMNet is multi-label, so `Snoring` and `Breathing` can both fire — useful, but it means one event is not one row. Decide in the UI whether to show a lane per class (recommended) or one merged lane.
- **Background noise:** do not denoise aggressively before a model trained on noisy YouTube audio; it can hurt. Instead, record a noise floor at the start of the session and flag low-SNR segments as "poor quality" (mirroring SPRSound's `Poor Quality` label).
- **Domain shift:** a digital stethoscope recording is not a phone recording. Expect YAMNet's `Wheeze` score to be weak on stethoscope audio; do not tune thresholds on one domain and deploy in another.

### 4.5 Evaluation of segmentation

Use **event-based F1** with a collar (e.g., ±0.2 s) and **PSDS** if you want a threshold-independent score; `sed_eval` and `psds_eval` implement both. Report per class, not just macro. On SPRSound, the labels are already event-level, so you can compute this directly. On AudioSet, you cannot (clip-level labels only).

---

## 5. Existing projects and related solutions

| Solution | What it actually does | Models / data | Code / weights | Limitations | Reusable for us |
|---|---|---|---|---|---|
| **ApneaApp** (UW + Microsoft Research, MobiSys 2015) | Phone emits inaudible FMCW sonar and senses chest/abdomen movement; detects apnea events | Sonar signal processing, not audio classification; clinical study vs PSG | No public code found | Small study; sonar, not microphone audio; not a screening questionnaire | Concept only; shows phone-only OSA sensing is possible |
| **AcuPebble SA100** (Acurable) | Wearable acoustic sensor on the neck; automated home OSA diagnosis | Proprietary; CE Class IIa, FDA 510(k) cleared 2021 | Closed | Regulated device, not open; different sensing principle | Competitive evidence that acoustic OSA triage is real; not reusable |
| **ApneaWhisper** (2025) | Whisper-based frame-level apnea/hypopnea segmentation | PSG-Audio 284 patients | Paper only; no public weights found | No external validation; CSA confused with normal; 2× A6000 training | Architecture reference; cannot be run |
| **CODA TB DREAM Challenge** (2024) | Open challenge for cough-based TB triage | 733k coughs, 2,143 participants, 7 countries | **Training data open via Synapse**; submitted model reports; not all code public | Cough-only AUROC ≤0.74; site confounding; test set withheld | **Primary dataset and benchmark for the recommended build** |
| **TBscreen** (Sharma et al., Sci Adv 2024) | Passive cough classifier for TB in Nairobi | Proprietary/collected dataset | No open code found | Single-site; not externally validated | Evidence that passive cough screening is feasible |
| **Hyfe** | Cough detection and monitoring platform | Proprietary CNN detector | Closed | Commercial; detector used to build CODA | Benchmark for cough detection quality; not reusable |
| **ResAppDx** (ResApp/Pfizer) | Smartphone cough + symptom diagnosis of paediatric respiratory disease | Proprietary | Closed | CE/TGA cleared; not open; different endpoint | Evidence that phone-cough triage can be regulated |
| **StethoMe** | AI stethoscope that detects wheezes, rhonchi, crackles; vendor states CE-marked medical algorithms | Proprietary | Closed | Requires hardware; paediatric focus | Evidence for wheeze/crackle detection; not reusable |
| **Swaasa** (India) | Commercial cough-based TB/respiratory screening | Proprietary | Closed | Claims need independent validation | Local-market context |
| **PANNs / panns_inference** | Open AudioSet taggers and SED | AudioSet | MIT, weights on Zenodo | Generic audio, not clinical | **Reusable model layer** |
| **YAMNet** | Open AudioSet tagger with frame scores | AudioSet | Apache-2.0; ONNX exports exist | Coarse classes; domain shift | **Reusable event layer** |
| **SPRSound challenge code** | Baselines and metrics for respiratory event detection | SPRSound | CC BY 4.0 repo | Paediatric stethoscope domain | **Reusable data + evaluation protocol** |
| **ICBHI classifiers** (many GitHub/HF) | 4-class cycle classification | ICBHI | Varies; some MIT | Small dataset; inconsistent splits | Secondary baseline |
| **SnoreLab / Sleep as Android / Somnofy** | Consumer snore/sleep tracking | Proprietary | Closed | No diagnostic claim; no clinical validation | UX reference for a sleep timeline |

**The gap.** There is no open, offline, explainable **review dashboard** that shows a health worker the actual clips, timestamps and confidences behind a screening suggestion, built on open data and runnable on a clinic laptop. The algorithms are crowded; the *review and trust layer* for PHC is not. That is the defensible contribution of this prototype — not a new classifier.

---

## 6. Clinical use-case comparison

Scoring: 1 = poor, 5 = excellent, from the perspective of a short hackathon with CPU-only infrastructure.

| Condition | PHC relevance | Open labelled data | Pretrained model available | Phone mic sufficient | Demo difficulty | Validatable in hackathon | Score | Verdict |
|---|---|---|---|---|---|---|---|---|
| **TB (cough triage)** | 5 | 5 (CODA, 1,105 training participants) | 3 (generic embeddings; no TB model) | **5** | 3 | 4 (published benchmark + held-out test via Synapse) | **25** | **Recommended** |
| **OSA (sleep apnea)** | 4 | 2 (PSG-Audio huge; APSAA 32 subjects) | 1 (no public apnea weights) | 4 (overnight phone) | 5 | 2 | 18 | Narrative-only; do not claim screening |
| **Asthma/COPD (wheeze/crackle)** | 5 | 4 (SPRSound, ICBHI) | 3 (community checkpoints) | 1 (needs digital stethoscope) | 3 | 4 | 20 | Strong fallback if hardware available |
| **Childhood pneumonia** | 5 | 1 (no large open cough+label dataset) | 1 | 4 | 4 | 1 | 16 | Not feasible now |
| **COVID-19** | 1 (post-pandemic) | 4 (Coswara, COUGHVID) | 3 | 5 | 3 | 3 | 19 | Wrong priority now |
| **Generic cough monitoring** | 4 | 4 | 5 (detectors exist) | 5 | 2 | 4 | 24 | Useful feature, not a screening task |

**Why TB wins.** It is the only row where a phone microphone, a large open labelled dataset, a published benchmark and a real PHC workflow all line up. It also matches the problem statement's "single common condition" requirement better than a multi-sound sleep platform.

**Why wheeze/crackle is the runner-up.** The data and timestamps are better than anything else in this report, and the segmentation demo would be excellent. But it requires a digital stethoscope at the PHC, which changes the deployment story and the cost. If your team already has one, switch to this.

**Why OSA loses despite being the stated idea.** The demo is easy to *narrate* and hard to *support*. You can show snoring events on a timeline; you cannot show that the patient has apnea. The moment a judge asks "what is the sensitivity and specificity of your screening?", the honest answer is "we have not measured it", and the project loses credibility. Keep OSA as a stretch demo with explicit "event review only" labelling.

---

## 7. Recommended system architecture

### 7.1 The three requested approaches

| | **A. General model + timestamps** | **B. General + specialist respiratory** | **C. General + apnea model + questionnaire** |
|---|---|---|---|
| Data flow | Audio → YAMNet/PANNs → events → clips → dashboard | A + SPRSound/ICBHI classifier on each clip → wheeze/crackle labels | A + apnea segmentation model → event timeline + STOP-Bang → risk band |
| Models | YAMNet or PANNs | A + fine-tuned AST/CNN | A + ApneaWhisper-like model (must be trained) |
| Datasets | AudioSet (pretrained), any audio | SPRSound / ICBHI | PSG-Audio / APSAA + questionnaires |
| Complexity | Low | Medium | High |
| CPU/GPU | CPU only | CPU (small model) | GPU for training; CPU inference possible |
| Storage | <1 GB | 1–2 GB | 100 GB–1 TB |
| Offline | Yes | Yes | Yes, after training |
| Main limitation | No clinical claim | Needs stethoscope; small datasets | No public model; weak validation |
| Verdict | Platform, not a product | Best if stethoscope available | Not credible in the time available |

### 7.2 Recommended architecture (a TB-specific variant of C)

```
┌────────────────────────────────────────────────────────────────────┐
│  Capture                                                           │
│  Guided 5-cough recording (phone/browser) or uploaded audio        │
└──────────────────────────────┬─────────────────────────────────────┘
                               ▼
┌────────────────────────────────────────────────────────────────────┐
│  Event layer (reusable)                                            │
│  VAD gate → YAMNet ONNX (10 s chunks) → threshold/merge → events   │
│  → clip export (0.5 s context) → event table + confidence          │
└──────────────────────────────┬─────────────────────────────────────┘
                               ▼
┌────────────────────────────────────────────────────────────────────┐
│  Clinical layer (TB-specific, swappable)                           │
│  Per-clip embedding (YAMNet 1024-d or PANNs 2048-d) → mean/quantile│
│  + symptom features (age, sex, cough duration, fever, night sweats,│
│    weight loss, haemoptysis, prior TB)                             │
│  → logistic regression / gradient boosting → probability           │
└──────────────────────────────┬─────────────────────────────────────┘
                               ▼
┌────────────────────────────────────────────────────────────────────┐
│  Review layer (the actual product)                                 │
│  Timeline with clips, confidence, quality flags                    │
│  Risk band + contributing factors + "not a diagnosis" banner       │
│  Clinician decision: refer for Xpert/CBNAAT, review, or discharge  │
│  Export JSON/PDF; audit log; no PII in filenames                   │
└────────────────────────────────────────────────────────────────────┘
```

**Why this is the smallest useful architecture.** It reuses one pretrained model for both event detection and embeddings, needs no GPU, stores only clips and features, and isolates the clinical claim in a small, replaceable head. If TB data access fails, you swap the head and keep the platform.

**What is deliberately not in it.** No apnea model, no AHI estimate, no continuous overnight processing in v1, no cloud, no mobile app, no EHR integration, no multi-disease claims.

---

## 8. Exact technology stack

### 8.1 Core (verified to work together in this session)

| Layer | Choice | Version | Why |
|---|---|---|---|
| Language | Python | 3.12 | Available; all libraries support it |
| Inference | `onnxruntime` | 1.31.0 [V] | No TensorFlow; 16 MB model; CPU |
| Numerics | `numpy` | 2.5.4 [V] | Already required |
| Audio I/O | `soundfile` | 0.13.x | WAV/FLAC read/write; libsndfile |
| Resampling / features | `librosa` (optional) | 0.10.x | Only if you need mel features for another model |
| Classifier | `scikit-learn` | 1.7.x | Logistic regression / GBM on embeddings |
| Data | `pandas` | 2.x | Metadata joins |
| API | `fastapi` + `uvicorn` | 0.115 / 0.34 | Small, typed, easy |
| UI (fast path) | `streamlit` | 1.40 | One-file dashboard; fastest hackathon path |
| UI (nicer path) | React 18 + Vite | — | If you want the timeline to look polished |
| Storage | SQLite | 3 | Events, reviews, audit log |
| Media | `ffmpeg` | 6/7 | Browser-compatible audio, clip export |
| Tests | `pytest` | 8.x | Segmentation unit tests |

### 8.2 Optional upgrades

| Need | Package | Cost |
|---|---|---|
| Better tagging / embeddings | `panns_inference` + `torch` | ~330 MB weights, ~800 MB install |
| Strongest embeddings | BEATs (`torch`) | ~1 GB install, slower CPU |
| VAD | `silero-vad` | 2 MB, MIT |
| Segmentation metrics | `sed_eval`, `psds_eval` | Small |
| PDF export | `reportlab` or browser print | Small |

### 8.3 Hardware

- **Minimum:** 2 vCPU, 2 GB RAM, 2 GB free disk. YAMNet ONNX fits comfortably (it ran in an 837 MB container [V]).
- **Recommended:** 4 vCPU, 8 GB RAM, 10 GB free disk.
- **GPU:** not needed for the recommended build. Needed only if you fine-tune AST/BEATs or train an apnea model.

---

## 9. Dataset download and model setup

### 9.1 Models (5 minutes)

```bash
mkdir -p models
# YAMNet ONNX (community export; 16 MB)
curl -L -o models/yamnet.onnx \
  https://huggingface.co/audiomagic/yamnet-onnx/resolve/main/yamnet.onnx
# Official 521-class map
curl -L -o models/yamnet_class_map.csv \
  https://raw.githubusercontent.com/tensorflow/models/master/research/audioset/yamnet/yamnet_class_map.csv

python3 -m pip install --user onnxruntime numpy soundfile
```

Sanity check:

```bash
python3 - <<'PY'
import onnxruntime as ort
s = ort.InferenceSession("models/yamnet.onnx", providers=["CPUExecutionProvider"])
print([(i.name, i.shape) for i in s.get_inputs()])
print([(o.name, o.shape) for o in s.get_outputs()])
PY
# expected: input waveform (1-D float32), output [frames, 521] + embedding + spectrogram
```

Alternatively, the official path (needs TensorFlow 2.x and `tf-keras`, ~1 GB RAM):

```bash
pip install tensorflow tf-keras resampy soundfile
curl -O https://storage.googleapis.com/audioset/yamnet.h5
```

### 9.2 SPRSound (first dataset; 10 minutes)

```bash
git clone --depth 1 https://github.com/SJTU-YONGFU-RESEARCH-GRP/SPRSound.git
# ~735 MB; annotations are JSON with millisecond start/end per event
python3 - <<'PY'
import json, glob
f = sorted(glob.glob("SPRSound/example/*.json"))[0]
print(json.load(open(f)))
PY
```

Licence: CC BY 4.0. Cite Zhang et al., *IEEE TBioCAS* 16(5):867–881, 2022.

### 9.3 CODA TB DREAM (clinical dataset; start immediately, approval takes time)

1. Create a free Synapse account: <https://www.synapse.org>.
2. Verify your identity and accept the data-use terms (the challenge required certification that you will not attempt re-identification, share the data, or use it outside the stated purpose).
3. Open the project: <https://www.synapse.org/Synapse:syn31472953> (short link `synapse.org/tbcough`).
4. Follow the data-access wiki page linked from the project; download the **training** partition only.
5. Download **solicited** coughs first. The longitudinal partition is ~715k clips and is not needed for a prototype; the solicited training set is ~9,772 clips (~0.9 GB [E]).
6. Keep the clinical CSV (age, sex, BMI inputs, cough duration, symptoms, prior TB, heart rate, temperature) — it is the other half of the model.

Do not redistribute the data. Do not put it in a public GitHub repo. Do not commit it to the demo container.

### 9.4 Optional datasets

```bash
# ESC-50: smoke tests and a cough/snore sanity check (CC BY-NC 3.0, test use only)
git clone --depth 1 https://github.com/karolpiczak/ESC-50.git

# APSAA: one full-night audio + polygraph, if you want the sleep demo (3.9 GB)
# Download APSAA.zip from https://zenodo.org/records/14096541 and unzip.

# COUGHVID (2.3 GB, CC BY 4.0)
# Download public_dataset_v3.zip from https://zenodo.org/records/7024894

# ICBHI 2017 (mirror; the official site's certificate had expired when checked)
# kaggle datasets download -d vbookshelf/respiratory-sound-database
```

### 9.5 PANNs upgrade path (optional)

```bash
pip install panns_inference torch torchaudio
python3 - <<'PY'
from panns_inference import AudioTagging
at = AudioTagging(checkpoint_path=None, device="cpu")  # downloads CNN14 (~327 MB)
print("PANNs ready")
PY
```

---

## 10. Staged implementation plan

Each stage is independently demoable. Do not start the next one until the acceptance criteria are met.

### Stage 1 — Run a pretrained model on a real recording

**Tools:** Python 3.12, `onnxruntime`, `numpy`, `soundfile`, YAMNet ONNX.
**Links:** YAMNet code and class map <https://github.com/tensorflow/models/tree/master/research/audioset/yamnet>; ONNX export <https://huggingface.co/audiomagic/yamnet-onnx>; test audio <https://github.com/karolpiczak/ESC-50>.
**Do:** load one SPRSound example WAV and one ESC-50 snoring clip; print the top-5 clip-level classes and the per-frame scores for `Cough`, `Sneeze`, `Snoring`, `Breathing`, `Wheeze`, `Gasp`.
**Expected output:** a table of classes and confidence, and a frame count consistent with `duration / 0.48`.
**Acceptance:** runs in under 10 s on CPU; top class is plausible for the snore clip (in my test: `Snoring` 0.989 at 0.48 s [V]).
**Blockers:** ONNX export shape differences; audio not 16 kHz mono; missing class map.

```bash
python3 detect.py --audio data/example.wav --topk 5
```

### Stage 2 — Generate sound-event predictions

**Do:** implement the threshold/merge/min-duration logic from §4.3; produce `events.json`.
**Links:** PANNs SED reference implementation <https://github.com/qiuqiangkong/audioset_tagging_cnn>.
**Acceptance:** at least one event on a known snore clip; no event on a silent clip; JSON schema stable.
**Blockers:** thresholds tuned on one domain; overlapping classes producing duplicate rows.

### Stage 3 — Produce timestamped events

**Do:** add per-class thresholds, median filtering, hysteresis, and confidence; add a `quality` flag from SNR.
**Links:** Silero VAD for gating <https://github.com/snakers4/silero-vad>.
**Acceptance:** on a hand-labelled 60 s clip, each event boundary is within ±0.5 s of the reference; confidence is monotonic with obvious true/false cases.
**Blockers:** YAMNet's 0.48 s hop is coarse for coughs shorter than 0.5 s; consider 0.24 s overlap or a dedicated cough detector later.

### Stage 4 — Automatically extract relevant clips

**Do:** write clips with 0.5 s pre/post context; name them without PII; store a manifest linking clip → event → source.
**Links:** `soundfile` <https://python-soundfile.readthedocs.io/>; `ffmpeg` <https://ffmpeg.org/>.
**Acceptance:** every event has a playable clip; durations are within [min_dur, 6 s]; a 10-minute recording produces a clip set in under 10 s.
**Blockers:** clipping at file boundaries; sample-rate mismatch; disk growth (cap clips per recording).

### Stage 5 — Build the timeline and playback dashboard

**Do:** FastAPI + a single-page UI (or Streamlit for speed): waveform overview, event lanes per class, click-to-play, confidence badges, "mark reviewed" and "flag for referral".
**Links:** <https://fastapi.tiangolo.com/>; <https://streamlit.io/>; Wavesurfer.js for the timeline <https://wavesurfer.xyz/>.
**Acceptance:** 500 events render in under 2 s; audio playback works in Chrome/Firefox; the reviewer can go from opening a recording to playing the first suspicious clip in under 30 s.
**Blockers:** browser codec support (export 16 kHz mono WAV or MP3 via ffmpeg); long-file waveform rendering (downsample peaks).

### Stage 6 — Evaluate a specialised respiratory or sleep model

**Do (recommended):** compute YAMNet 1024-d embeddings for each CODA cough clip; train logistic regression / gradient boosting with **subject-level** cross-validation; compare with PANNs embeddings. Optionally, run an ICBHI checkpoint on SPRSound to see domain shift.
**Links:** CODA data <https://www.synapse.org/Synapse:syn31472953>; PANNs <https://github.com/qiuqiangkong/audioset_tagging_cnn>; ICBHI checkpoint <https://huggingface.co/Atakanisik/ICBHI-AST-SAM>; scikit-learn <https://scikit-learn.org/>.
**Acceptance:** subject-level AUROC ≥0.65 on internal folds (published cough-only range 0.69–0.74 [D]); no clip-level leakage; calibration plot produced.
**Blockers:** Synapse approval; class imbalance; site confounding; embeddings extracted per clip are noisy (aggregate mean + quantiles).

### Stage 7 — Add a symptom questionnaire and a condition-specific workflow

**Do:** capture age, sex, cough duration, fever, night sweats, weight loss, haemoptysis, prior TB, smoking; combine with audio score; show a risk band with the contributing factors. For OSA (stretch), use STOP-Bang instead.
**Links:** STOP-Bang <http://www.stopbang.ca/>; WHO TB screening guidance <https://www.who.int/publications/i/item/9789240022676>.
**Acceptance:** combined model beats audio-only on held-out folds; the UI never says "TB" or "apnea" as a diagnosis; every result has a "not a diagnosis" banner and a recommended next step.
**Blockers:** missing values; questionnaire burden; clinicians overriding the score (log overrides).

### Stage 8 — Evaluate against labelled data and document limitations

**Do:** freeze the model; evaluate on a held-out subject split (or the challenge test via Synapse if available); report AUROC, sensitivity at 80% sensitivity/60% specificity, calibration, subgroup results, event-detection F1, and a failure analysis.
**Links:** `psds_eval` <https://github.com/desed/psds_eval>; `sed_eval` <https://github.com/TUT-ARG/sed_eval>; scikit-learn metrics <https://scikit-learn.org/stable/modules/model_evaluation.html>.
**Acceptance:** a one-page evaluation report with confidence intervals and an explicit "not validated" statement; no metric without its denominator.
**Blockers:** no access to the withheld test set; small subgroup sizes; no external site.

---

## 11. Evaluation methodology

### 11.1 Event detection (the platform)

- **Metric:** event-based F1 with ±0.2 s collar; PSDS for threshold independence; per-class and macro.
- **Data:** SPRSound test split (event-level ground truth, 7 classes). Optionally ICBHI cycles.
- **Baselines:** energy gate only; YAMNet thresholds; PANNs SED.
- **Report:** precision/recall per class, false positives per hour, boundary error distribution, performance vs SNR.

### 11.2 Clinical classifier (TB)

- **Split:** by participant, never by clip. Use `GroupKFold` on participant ID.
- **Primary metric:** AUROC with 95% bootstrap CI (1,000 resamples), plus sensitivity at the published operating point (80% sensitivity) and specificity there.
- **Secondary:** calibration (Brier score, reliability curve), decision-curve analysis, subgroup AUROC by country, sex, HIV status (if available), and age band.
- **Benchmark:** CODA cough-only AUROC 0.689–0.743; cough + clinical 0.78–0.83 [D]. If you land in that range with a simple head, you have reproduced the literature; if you land far above it, suspect leakage.
- **External validation:** the challenge's withheld test set via Synapse, if still available (it was reserved for challenge evaluation; do not assume post-challenge access). Without it, your result is internal only, and you should say so.

### 11.3 What evidence a *screening* claim would require

1. Prospective, consecutive recruitment in the target PHC population (not a curated challenge set).
2. A pre-specified threshold and operating point, locked before evaluation.
3. Blinded comparison against a microbiological reference standard.
4. Adequate sample size for the intended sensitivity (the WHO TPP is ≥90% sensitivity, ≥70% specificity for TB triage [D]).
5. External validation at a different site.
6. Evidence that the tool changes referral or time-to-diagnosis, not just AUROC.
7. A regulatory pathway (CDSCO in India; FDA/MDR elsewhere) and a post-market surveillance plan.

A hackathon cannot produce 1–7. It can produce a credible *demonstration* and a reproducible evaluation plan. Say so.

### 11.4 Usability evaluation

- 5–8 health workers; task: review one recording, decide refer/not, in under 3 minutes.
- Measure time-to-decision, agreement with an expert reviewer, SUS score, and the number of clips played before deciding.
- Log overrides and ask why. The override reasons are the most useful product insight you will get.

---

## 12. Licensing, privacy and clinical limitations

### 12.1 Licences

| Asset | Licence | Practical consequence |
|---|---|---|
| SPRSound | CC BY 4.0 [V] | Commercial use allowed with attribution |
| Coswara | CC BY 4.0 [D] | Attribution required |
| COUGHVID | CC BY 4.0 [V] | Attribution required |
| PSG-Audio | CC BY 4.0 per dataset page/mirror [D] | Verify on the Science Data Bank record before publishing |
| APSAA | Academic/non-commercial, no redistribution [V] | Demo only; do not ship |
| CODA TB | Data-use agreement; no redistribution [D] | Do not commit data; do not share credentials; delete on request |
| AudioSet ontology/annotations | CC BY 4.0; underlying videos YouTube terms [D] | Do not redistribute audio |
| YAMNet (TF) | Apache-2.0 [D] | Permissive; keep notices |
| YAMNet ONNX export | Check the export's LICENSE [U] | Prefer exporting it yourself for a clean chain |
| PANNs | MIT [V] | Permissive |
| AST | BSD-3-Clause [V] | Permissive |
| BEATs | MIT [V] | Permissive |
| Whisper | MIT [V] | Permissive |
| Silero VAD | MIT [V] | Permissive |
| ESC-50 | CC BY-NC 3.0 [D] | Test fixture only; not for a commercial demo |

### 12.2 Privacy

- Audio of a coughing patient is identifiable (voice, background, family members). Treat it as PHI.
- Process locally by default; no cloud upload. If you must upload, encrypt in transit and at rest, and use a data-processing agreement.
- Strip metadata; use random participant IDs; never put names or phone numbers in filenames.
- Record consent for the demo; use your own team's audio or public data, not patients, unless you have ethics approval.
- Retention: delete raw audio after feature extraction unless the clinician needs playback; keep an audit log of who listened.
- India: the Digital Personal Data Protection Act 2023 applies; get consent and minimise data. Elsewhere, map to HIPAA/GDPR equivalents.

### 12.3 Clinical limitations (say these in the demo)

- This is **not** a diagnostic device and has **not** been validated in patients.
- A positive screen means "refer for evaluation", not "has TB/apnea".
- A negative screen does **not** rule out disease; symptomatic patients still need evaluation.
- Cough-only TB models are below the WHO triage target on their own; the clinical features do most of the work.
- Site, language, device and background noise can change performance; the CODA authors report country-level variation.
- Snoring is not apnea; silence is not apnea; an audio timeline is not an AHI.
- Dataset labels are imperfect; expert adjudication is the ceiling, not the truth.

---

## 13. Recommended minimum viable demo

**Scenario (90 seconds).** A health worker opens the app on a laptop. They enter age, sex, cough duration and three symptoms, then play a 30-second recording of five coughs (use a team member or a public clip). The app shows:

1. A waveform with five highlighted cough events, each with a confidence badge and a play button.
2. A timeline lane for cough/sneeze/breathing, plus a "poor quality" flag if SNR is low.
3. A risk band (low / intermediate / high) with the top contributing factors and the audio score.
4. A clear recommendation: "Refer for sputum Xpert/CBNAAT" or "Review clinically", plus the mandatory disclaimer.
5. An export button producing a one-page JSON/PDF with clips, timestamps, model version and reviewer decision.

**What makes it credible.** Every number is traceable: the clip, the timestamp, the confidence, the model version, the dataset it was trained on. The clinician can disagree and the system logs it. Nothing claims a diagnosis.

**What to leave out.** Overnight recording, apnea/AHI, wheeze/crackle, multi-disease, real-time streaming, mobile app, cloud, user accounts, EHR integration, fine-tuning a large model.

**Build order for a 36-hour hackathon.**

| Hours | Work |
|---|---|
| 0–4 | Environment, YAMNet ONNX, event extraction, clip export on a sample recording |
| 4–8 | Start CODA Synapse access (do this first thing); build the timeline UI shell |
| 8–16 | Embeddings + logistic regression on CODA solicited coughs; subject-level CV |
| 16–22 | Symptom form, risk band, disclaimer, export |
| 22–30 | End-to-end polish, 10 test recordings, error handling, quality flags |
| 30–36 | Evaluation table, demo script, limitations slide, backup video |

**Fallback if Synapse approval does not arrive.** Demo the event pipeline on SPRSound/ESC-50 and present the CODA benchmark as the clinical plan, with the classifier as a clearly labelled stub. Do not fake a risk score.

---

## 14. Unresolved questions and decisions

1. **Condition commitment.** TB vs wheeze/crackle vs OSA. This report recommends TB. If the team has a digital stethoscope and a paediatric partner, wheeze/crackle becomes competitive.
2. **Data access.** Will Synapse identity verification complete in time? Who on the team owns it? Is the withheld test set still available post-challenge?
3. **Target population.** Adults with ≥2 weeks cough (CODA's population) vs community screening (different prevalence, different PPV). The model's PPV will not transfer to a low-prevalence setting without recalibration.
4. **Device and acoustics.** Which phone, which distance, which room? CODA used a tripod at 60–90 cm in a quiet room; a PHC corridor is not that.
5. **Language and consent.** The questionnaire and disclaimers need local-language versions; consent for audio storage is not optional.
6. **Operating point.** What sensitivity/specificity does the PHC accept, given the cost of a missed TB case vs an unnecessary Xpert test?
7. **Clinician workflow.** Who reviews? When? What do they do with a "high" band? If the answer is "nothing changes", the tool has no value.
8. **Regulatory path.** If this were to go beyond the hackathon: CDSCO (India) classification, clinical investigation, and a quality management system. Budget months, not days.
9. **Model upgrade.** Is YAMNet good enough for the event layer, or do you need PANNs/BEATs? Decide with the Stage 6 comparison, not by default.
10. **Licence of the ONNX export.** For a public demo, export YAMNet yourself with `tf2onnx` and record the conversion command, or use the official TF model.

---

## 15. Direct answers to the eight questions

**1. Which pretrained model should we run first?**
**YAMNet, via the ONNX export.** It runs in 16 MB, needs no TensorFlow, emits frame-level scores every 0.48 s for 521 classes including `Cough`, `Sneeze`, `Snoring`, `Breathing`, `Wheeze` and `Gasp`, and processed audio at ~230× realtime in 10 s chunks on 2 vCPU in my test [V]. Use PANNs CNN14 as the accuracy upgrade once the pipeline works.

**2. Which dataset should we download first?**
**SPRSound**, today: 735 MB, CC BY 4.0, event-level millisecond timestamps, one `git clone`. It lets you prove the segmentation layer immediately. **At the same time, start the CODA TB Synapse access request**, because identity verification and the data-use agreement are the long pole; that is the dataset the clinical claim depends on.

**3. Can we detect sound events and extract timestamped clips without training a model?**
**Yes — demonstrated.** YAMNet frame scores → threshold/merge/pad → WAV clips. In the smoke test, a 5 s snoring clip produced `Snoring` 0.0–1.5 s (0.989) and 2.9–4.3 s (0.45), plus breathing events and four exported clips [V]. Caveats: 0.48 s resolution, coarse classes, and unproven accuracy on stethoscope or distant-phone audio.

**4. Which models actually support temporal segmentation?**
- **YAMNet:** frame-level scores at 0.48 s (not true event boundaries, but usable).
- **PANNs `DecisionLevelMax/Avg/Att`:** documented frame-wise SED.
- **ApneaWhisper:** 10 ms frame-level onsets/offsets, but no public weights found.
- **WhisperSeg:** token-based segmentation; official repo not confirmed.
- **AST, BEATs, VGGish:** clip-level only; you must slide a window and post-process.
- **Silero VAD:** speech/non-speech timestamps (useful as a gate, not a clinical detector).

**5. Is sleep-apnea screening feasible with the available data?**
**No, not as a screening claim.** You can build an apnea *event-review demo* with APSAA (32 subjects, 3.9 GB) or one PSG-Audio subject, and you can show snoring/gasping timelines. You cannot produce a validated screen: PSG-Audio is ~1 TB, APSAA is too small and non-commercial, ApneaWhisper has no public weights and no external validation (frame F1 0.70), and snoring/silence do not establish apnea. STOP-Bang alone is a validated *questionnaire* screen (sensitivity 84/93/100% for AHI >5/15/30 at score ≥3, with modest specificity) [D] — use it as context, not as proof that audio works.

**6. If not, what single clinical screening task is more feasible?**
**Cough-based TB triage in adults with ≥2 weeks of cough**, using the CODA TB DREAM training set (1,105 participants, 7 countries, phone audio), frozen audio embeddings, routine symptoms, and a clinician review dashboard. Published benchmark: cough-only AUROC 0.69–0.74; cough + clinical 0.78–0.83, with 73.8% specificity at 80% sensitivity for the best model [D]. Runner-up: wheeze/crackle screening with SPRSound/ICBHI, if a digital stethoscope is available.

**7. What is the smallest working prototype we can build?**
Guided five-cough capture → YAMNet event detection → clip extraction → frozen-embedding classifier trained on CODA → symptom form → risk band + clip timeline + disclaimer → JSON/PDF export. One Python service, one page, SQLite, no GPU, no cloud. Roughly 1.5–2 days of work for one person who knows Python, plus the data-access wait.

**8. What should we implement first, and what should we leave out?**
**First:** YAMNet ONNX event extraction, clip export, timeline UI, CODA classifier, symptom form, disclaimer. **Leave out:** OSA/AHI, apnea models, wheeze/crackle, multi-disease claims, overnight processing, real-time streaming, mobile apps, cloud, EHR integration, and any language that says "diagnosis".

---

## Appendix A — Verified smoke test

**Environment:** Linux, 2 vCPU, 837 MB RAM, Python 3.12, `onnxruntime` 1.31.0, `numpy` 2.5.4, `soundfile`, YAMNet ONNX (16 MB) from `audiomagic/yamnet-onnx`, class map from the official TensorFlow repository.

**Audio:** ESC-50 clips (5 s, consumer recordings): snoring `1-20545-A-28.wav`, coughing `1-19111-A-24.wav`, sneezing `1-26143-A-21.wav`, breathing `1-18631-A-23.wav`. Resampled to 16 kHz mono with linear interpolation for the test.

### A.1 Per-clip results

| Clip | Top-5 clip-level classes (mean) | Target-class maxima |
|---|---|---|
| Snoring | Breathing 0.240, Silence 0.215, Snoring 0.161, Speech 0.087, Snort 0.080 | **Snoring 0.989 @ 0.48 s**; Breathing 0.995 @ 0.48 s |
| Coughing | Silence 0.800, Speech 0.057, Cough 0.038, Laughter 0.014, Hiccup 0.010 | Cough 0.324 @ 0.00 s (weak; clip has leading silence) |
| Sneezing | Silence 0.755, Cough 0.091, Sneeze 0.057, Speech 0.049, Throat clearing 0.019 | Cough 0.908 @ 0.00 s; Sneeze 0.559 @ 0.00 s |
| Breathing | Gasp 0.287, Breathing 0.262, Sigh 0.240, Snort 0.201, Sneeze 0.107 | Gasp 0.918; Breathing 0.795; Wheeze 0.306 |

**Interpretation.** The event chain works and localises the snore correctly. The cough clip shows the main weakness: with 5 s clips that include silence, the mean score is dominated by `Silence`, and a single-frame `Cough` score of 0.32 would be missed by a 0.5 threshold. Use per-class thresholds, VAD pre-gating, and report peak (not mean) confidence per event.

### A.2 Inference speed

| Input | Time | Throughput |
|---|---|---|
| 5 s clip | 0.02–0.03 s | ~200× realtime |
| 30 s whole file | 0.17 s | 172× realtime |
| 60 s whole file | 0.50 s | 120× realtime |
| 120 s whole file | 3.04 s | 40× realtime |
| 300 s whole file | 41.55 s | **7.2× realtime** |
| 300 s in 10 s chunks | 1.31 s | **229.6× realtime** |

**Conclusion:** chunk long recordings. An 8-hour overnight file at 229× realtime is about 2 minutes of CPU; at 7.2× it is over an hour. This is a real engineering constraint, not a theoretical one.

### A.3 Event extraction output (5 s snore clip)

```json
[
  {"label": "Snoring",   "start": 0.0, "end": 1.46, "peak_confidence": 0.989},
  {"label": "Breathing", "start": 0.0, "end": 1.46, "peak_confidence": 0.995},
  {"label": "Snoring",   "start": 2.86, "end": 4.34, "peak_confidence": 0.45},
  {"label": "Breathing", "start": 2.86, "end": 4.82, "peak_confidence": 0.698}
]
```

Four playable WAV clips were written to `clips/` with names like `00_snoring_0.0-1.5.wav`. That is the requested "timestamped event → extracted clip" behaviour, with no training.

### A.4 What this test does not prove

- It does not measure accuracy on clinical audio (stethoscope, phone at 1 m, hospital noise).
- It does not validate the class thresholds; they were eyeballed.
- It does not test overlap, long recordings, or the UI.
- It uses ESC-50, a non-commercial test fixture, not a clinical dataset.

---

## Appendix B — AudioSet class coverage

Checked against the official 521-class YAMNet map and the 632-class ontology [V]:

| Target | In AudioSet ontology | In YAMNet's 521 classes |
|---|---|---|
| Snoring | Yes (`/m/01d3sd`) | **Yes** |
| Cough | Yes (`/m/01b_21`) | **Yes** |
| Sneeze | Yes (`/m/01hsr_`) | **Yes** |
| Wheeze | Yes (`/m/07mzm6`) | **Yes** |
| Gasp | Yes (`/m/07s0dtb`) | **Yes** |
| Breathing | Yes (`/m/0lyf6`) | **Yes** |
| Snort | Yes (`/m/07q0yl5`) | **Yes** |
| Sigh | Yes (`/m/07plz5l`) | **Yes** |
| Hiccup | Yes (`/m/02p3nc`) | **Yes** |
| Throat clearing | Yes (`/m/0dl9sf8`) | **Yes** |
| Crackle | Yes (`/m/07pzfmf`) | **No** |
| Stridor | No | No |
| Rhonchi | No | No |
| Teeth grinding | No (`Grind` exists but is not dental) | No |
| Sleep talking | No | No |

**Consequence:** the general model can support a cough/snore/gasp/breathing demo, but not a wheeze/crackle/stridor product. Those need SPRSound/ICBHI-trained models.

---

## Appendix C — References

Primary sources checked on 21 October 2026.

**Datasets and challenge documentation**

1. Gemmeke et al. AudioSet. <https://research.google.com/audioset/>; ontology (632 classes) <https://github.com/audioset/ontology>; YAMNet class map <https://github.com/tensorflow/models/blob/master/research/audioset/yamnet/yamnet_class_map.csv>.
2. Korompili et al. "PSG-Audio, a scored polysomnography dataset with simultaneous audio recordings for sleep apnea studies." *Scientific Data* 8:197 (2021). <https://doi.org/10.1038/s41597-021-00977-w>; dataset <https://www.scidb.cn/en/detail?dataSetId=778740145531650048>; partial mirror <https://huggingface.co/datasets/dust-systems/psg-audio>.
3. González-Martínez et al. APSAA. Zenodo (2024). <https://zenodo.org/records/14096541>.
4. Zhang et al. "SPRSound: Open-Source SJTU Paediatric Respiratory Sound Database." *IEEE TBioCAS* 16(5):867–881 (2022). <https://github.com/SJTU-YONGFU-RESEARCH-GRP/SPRSound>.
5. Rocha et al. ICBHI 2017 respiratory sound database. <https://bhichallenge.med.auth.gr/ICBHI_2017_Challenge> (TLS certificate expired when checked); Kaggle mirror <https://www.kaggle.com/datasets/vbookshelf/respiratory-sound-database>.
6. Bhattacharya et al. "Coswara: A respiratory sounds and symptoms dataset…" *Scientific Data* 10:397 (2023). <https://pmc.ncbi.nlm.nih.gov/articles/PMC10287715/>.
7. Orlandic et al. "The COUGHVID crowdsourcing dataset." *Scientific Data* 8:156 (2021). <https://www.epfl.ch/labs/esl/index-html/datasets/coughviddataset/>; data <https://zenodo.org/records/7024894>.
8. Huddart et al. "A dataset of Solicited Cough Sound for Tuberculosis Triage Testing." *Scientific Data* 11:1149 (2024). <https://pmc.ncbi.nlm.nih.gov/articles/PMC11489852/>.
9. CODA TB DREAM Challenge. Synapse project `syn31472953`. <https://www.synapse.org/Synapse:syn31472953>.
10. Piczak. ESC-50. <https://github.com/karolpiczak/ESC-50>.

**Models**

11. Howard et al. YAMNet / MobileNet. <https://github.com/tensorflow/models/tree/master/research/audioset/yamnet>; TF Hub <https://tfhub.dev/google/yamnet/1>.
12. Kong et al. "PANNs: Large-Scale Pretrained Audio Neural Networks." *IEEE/ACM TASLP* 28 (2020). <https://github.com/qiuqiangkong/audioset_tagging_cnn>; weights <https://zenodo.org/record/3987831>.
13. Gong et al. "AST: Audio Spectrogram Transformer." Interspeech 2021. <https://github.com/YuanGongND/ast>.
14. Chen et al. "BEATs: Audio Pre-Training with Acoustic Tokenizers." <https://github.com/microsoft/unilm/tree/master/beats>.
15. Kim et al. "ApneaWhisper: Transformer-Based Audio Segmentation for Fine-Grained Non-Invasive Sleep Apnea Detection." *Nature and Science of Sleep* 17:2455–2468 (2025). <https://pmc.ncbi.nlm.nih.gov/articles/PMC12506788/>.
16. Silero VAD. <https://github.com/snakers4/silero-vad>.
17. OpenAI Whisper. <https://github.com/openai/whisper>.
18. Community ICBHI AST checkpoint. <https://huggingface.co/Atakanisik/ICBHI-AST-SAM>.

**Clinical and regulatory evidence**

19. Jaganath et al. "Accelerating cough-based algorithms for pulmonary tuberculosis screening: Results from the CODA TB DREAM Challenge." medRxiv (2024). <https://www.medrxiv.org/content/10.1101/2024.05.13.24306584v1.full>.
20. Chung et al. STOP-Bang validation. *Anesthesiology* 108(5):812–821 (2008); updated analyses <https://pmc.ncbi.nlm.nih.gov/articles/PMC4153119/>.
21. Nandakumar et al. "Contactless Sleep Apnea Detection on Smartphones" (MobiSys 2015). <https://apnea.cs.washington.edu/apneaapp.pdf>.
22. Acurable AcuPebble SA100 FDA 510(k) K210480. <https://www.accessdata.fda.gov/cdrh_docs/pdf21/K210480.pdf>.
23. ResAppDx CE/TGA summary. <https://digitalhealth.org.au/wp-content/uploads/2020/06/ResAppDx-EU-flyer.pdf>.
24. StethoMe AI stethoscope. <https://www.stethome.com/>.
25. Sharma et al. "TBscreen: A passive cough classifier for tuberculosis screening." *Science Advances* (2024). <https://www.science.org/doi/10.1126/sciadv.adi0282>.

**Tooling**

26. ONNX Runtime. <https://onnxruntime.ai/>.
27. `sed_eval` / `psds_eval` for event-based metrics. <https://github.com/desed/psds_eval>; <https://github.com/TUT-ARG/sed_eval>.

---

### Final note on honesty

The strongest thing this prototype can say is: *"Here are the events we found, here is the evidence, here is the model's confidence, here is how it was evaluated, and here is what it cannot tell you."* That is more persuasive to clinicians and judges than a diagnostic claim you cannot defend — and it is the difference between a demo and a device.
