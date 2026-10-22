# SleepAtlas — respiratory screening assistant

Takes an overnight recording, finds respiratory sounds in it, cuts them into
timestamped clips, and lets a PHC worker ask why each one was flagged.

Audio never leaves the machine: decoding, scoring, segmentation, clip cutting,
storage and the why-panel are all local. There is no hosted model wired in yet.

## Run it

The review workspace is a React + TypeScript app in `web/`, built into
`static/app/` and served by the same Python process. Node 20+ is needed to
build it, not to run it.

```bash
npm --prefix web install
npm --prefix web run build
python3 -m pip install -r requirements.txt   # numpy, onnxruntime, soundfile
python3 main.py                              # http://127.0.0.1:8931
```

For frontend work, `npm --prefix web run dev` starts Vite with hot reload and
proxies `/api`, `/clips` and `/audio` to `127.0.0.1:8931`.

Four pages:

| URL | What |
|---|---|
| `/` | the landing page — name, one line, and the two ways in |
| `/dashboard` | the review workspace — React app, what the health worker reads in the morning |
| `/classic` | the previous single-file workspace, kept until the React port reaches parity |
| `/m` | the phone screen that records the night — **design mock**, analysis simulated |

The workspace header's wordmark links back to `/`, and the phone mock has a back
link in its top bar and beside its notes.

`/dashboard` is served with the patient list already inlined, so it paints the
records immediately instead of flashing an empty upload state. It opens on the
list and waits for a choice; `?case=<id>` opens a specific night directly, and an
unknown id falls back to the list.

### Voice assistant (optional)

The dashboard has a chat bubble in the bottom-right corner; it opens the voice
panel above it. Without configuration the panel explains what is missing and
the rest of the app works normally.

1. Create an agent in the ElevenLabs dashboard and add the eight tools from
   `elevenlabs/tools.json`. Turn on **Wait for response** for each tool, and
   keep the names exactly as written — the browser registry is case-sensitive.
2. Give the server the agent id:

   ```bash
   ELEVENLABS_AGENT_ID=agent_... python3 main.py
   ```

   For a **public** agent add `ELEVENLABS_PUBLIC_AGENT=1`; the id is then served
to the browser directly. For a private agent set `ELEVENLABS_API_KEY` as well;
the key stays in Python, which mints a short-lived token at
`POST /api/voice/session` (six per minute per client). Never put the API key in
the page.
3. Reload, click the chat bubble, allow the microphone, and ask for something
   like "show me the loud coughs" or "open P-014 on 14 October".

The agent can only call the eight registered tools — switch view, zoom the
timeline, open the summary, show evidence, pull up the key sounds, focus a
chart, filter/highlight findings, and open a patient/night. Every call is
validated against a schema and returns text; the model cannot run arbitrary
code or invent an action.

**Privacy:** recordings and scoring stay on this machine, but live microphone
audio is sent to ElevenLabs while a voice session is open. Leave voice off when
that is not acceptable.

### Demo patients (no upload needed)

```bash
python3 seed_demo.py          # 8 patients, 174 nights, ~15,000 sounds, playable clips
python3 seed_demo.py --reset  # clear the demo set first (it replaces itself either way)
```

Run this once and the workspace opens on a list of patients, not an empty drop
zone: eight records to choose from, then a month calendar showing which nights were
actually recorded, coughs and snoring per night, a histogram of when in the
night the sounds fall, and a recording log listing every file. Clicking a day
in the calendar, a point on the trend, or a row in the log opens that night's
strip and event list.

The names and clinical notes are invented. The sound clips are cut from real,
openly licensed recordings in `audio/` (credits and licences in
`audio/ATTRIBUTIONS.md`); the seeder reuses a small shared pool of them instead
of writing a file per event, so `data/clips` stays small. Seeded patients carry
`patients.is_demo`; their cases have no model name. `data/` is gitignored, so a
fresh clone needs this step.

If a sound has no recording in `audio/`, the seeder falls back to a generated
burst so the dashboard still runs.

If pip refuses with `externally-managed-environment` (Debian/Ubuntu), use a
virtual environment:

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python main.py
```

`SLEEPATLAS_PORT=9000 python3 main.py` to use another port. On Windows use
`python` instead of `python3`.

Models live in `models/` (16 MB ONNX + class map). If they are missing:

```bash
mkdir -p models
curl -L -o models/yamnet.onnx \
  https://huggingface.co/audiomagic/yamnet-onnx/resolve/main/yamnet.onnx
curl -L -o models/yamnet_class_map.csv \
  https://raw.githubusercontent.com/tensorflow/models/master/research/audioset/yamnet/yamnet_class_map.csv
```

### Phone recordings (m4a/aac)

`soundfile` reads wav, flac and ogg. For m4a/aac/opus the server shells out to
`ffmpeg`, so install it (`apt install ffmpeg`, `brew install ffmpeg`, or the
Windows build) or convert to WAV first. Without it, those uploads fail with a
message that says so.

## CLI

```bash
python3 run.py night.wav                      # events as a table
python3 run.py night.wav --json out.json      # machine-readable
python3 run.py night.wav --clips data/clips   # cut each event to its own WAV
python3 run.py night.wav --threshold Cough=0.4
```

## Tests

```bash
python3 -m unittest test_smoke -v      # 18 Python tests
npm --prefix web test                  # 21 frontend tests
npm --prefix web run typecheck         # tsc --noEmit
```

The Python tests use generated silence and noise plus synthetic score tracks,
not the demo recordings. The frontend tests cover the reducer and every voice
tool handler, including that the registry matches `elevenlabs/tools.json`.
The demo audio itself lives in `audio/` (see `audio/ATTRIBUTIONS.md`).

## Files

| File | Role |
|---|---|
| `pipeline.py` | decode → 16 kHz mono → 10 s blocks → YAMNet scores, plus a peak envelope |
| `segment.py` | scores → events (threshold, 3-frame median, merge, pad, silence gate) |
| `clips.py` | cut one event into its own WAV |
| `store.py` | SQLite: patients, cases, events, reviews |
| `answers.py` | the "why was this flagged" answer, built only from stored records |
| `main.py` | HTTP server, upload/poll/why/review/export endpoints, voice config and token minting |
| `web/src/` | React review workspace: reducer store, API client, patient rail, Overview/Timeline/Findings/Evidence tabs, charts, night strip, event list, summary, voice launcher |
| `web/src/voice/` | tool schemas, validated handlers and the ElevenLabs `ConversationProvider` dock |
| `elevenlabs/tools.json` | the same tool definitions to paste into the ElevenLabs dashboard |
| `static/landing.html` | the start page at `/`; hand-written HTML, no bundle |
| `static/app/` | built React bundle served at `/dashboard` |
| `static/index.html` | previous single-file workspace, still served at `/classic` |
| `static/mobile.html` | phone capture mock: idle → recording → analysing → morning summary |
| `run.py` | CLI |
| `seed_demo.py` | demo patients, nights and events; builds the shared clip pool from `audio/` |
| `audio/` | openly licensed source recordings for the demo, with credits |

## Measured, not estimated

On this container (2 vCPU, no GPU), 10 minutes of audio:

- scoring: 2.8 s (**213× realtime**), peak RSS 126 MB
- through the web UI, upload → events → clips: 11 s

An 8-hour recording extrapolates to roughly 2.5 minutes of scoring. That is an
extrapolation from the 10-minute run, not a measurement of an 8-hour file.

## Known limitations

- **Short sounds are dropped on purpose.** The 3-frame median filter removes
  one-frame blips, so anything shorter than ~1 s can be missed. It is the
  trade-off that keeps an 8-hour recording from filling with noise spikes.
- **Thresholds are unvalidated.** 0.30 is a starting value from the research
  report; one measured cough scored 0.32, so some real coughs sit close to it.
- **No clinician has reviewed the labels or the possible explanations.**
- **Clips are capped at 300 per recording**; beyond that the UI plays the
  source audio at the event's timestamp instead.
- **The voice agent has not been run against a live ElevenLabs agent here.**
  The registry, schemas and handlers are tested through a stubbed browser hook,
  and the token path is unit-tested, but a real session needs your agent id and
  credentials.
- **Voice is navigation, not diagnosis.** The tools move and filter the
  existing evidence; they cannot add findings or answer clinical questions
  beyond the deterministic `answers.py` text.
- **The phone page is still a design mock**; it does not upload or run the
  pipeline.
