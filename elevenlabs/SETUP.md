# ElevenLabs agent setup

The browser registers the eight tools in `tools.json` when the page loads. The
ElevenLabs agent needs tools with the **same names and parameters**; the names
are case-sensitive, and a mismatch shows up in the dock as
“The agent asked for an unknown tool”.

## 1. Create the agent

In the ElevenLabs dashboard, create an agent and use the **WebRTC** transport.
The dashboard's voice dock calls `startSession()` from `@elevenlabs/react`, so
no websocket URL is needed in the browser.

Suggested first message:

> Ask me about this record — I can open a night, filter the sounds, or show the
> evidence behind a finding.

Suggested system prompt (paste as-is):

```text
You control a respiratory-sound review dashboard through tools. The record on
screen is the only source of truth.

Rules:
- Use a tool for every navigation or filtering request; do not claim the screen
  changed unless a tool returned a result.
- Repeat the numbers the tool returns. Never invent counts, times, patient ids,
  scores or diagnoses.
- Times in tool parameters are seconds from the start of the recording. Convert
  "2am"-style requests only when the recording start time is known; otherwise
  ask which elapsed time they mean.
- The labels are model scores, not clinical findings. If asked whether someone
  has a condition, say this record cannot answer that and point to the evidence
  panel and the limits section.
- Prefer the current patient and night. Change them only when the user names a
  patient id or a date.
- Keep replies to one or two sentences.
```

Keep the prompt short. The tools do the navigation; every tool returns a
sentence with the real numbers, so the agent should repeat that sentence rather
than recompute anything.

## 2. Add the tools

For each entry in `tools.json`, create a **Client tool** in the agent:

| Field | Value |
|---|---|
| Name | exactly the `name` in `tools.json` |
| Description | the `description` in `tools.json` |
| Parameters | the `parameters` JSON Schema in `tools.json` |
| Wait for response | **on** — the browser returns the sentence the agent speaks |

The eight tools:

| Tool | What it changes on screen |
|---|---|
| `switch_view` | scrolls to overview, timeline, findings or evidence |
| `show_timeline` | zooms the night strip to `from_s`–`to_s` |
| `open_summary` | opens the night or record-wide summary dialog |
| `show_evidence` | selects the nearest/identified sound and loads its evidence |
| `show_key_sounds` | scrolls to the strongest sounds, each playable and downloadable |
| `show_charts` | focuses the calendar, cough trend or hour-of-night chart |
| `highlight_findings` | filters the list by label and/or `min_peak`, marks the strongest rows |
| `open_record` | opens another patient and/or recorded night |

Do not add webhook, server or “system” tools for these. They run in the page;
a server tool would bypass the reducer and the UI would not move.

## 3. Point the server at the agent

Choose one mode. If both variables are set, public mode wins and the key is
ignored.

```bash
# public agent: authentication OFF; the id is safe in the browser
ELEVENLABS_AGENT_ID=agent_... ELEVENLABS_PUBLIC_AGENT=1 python3 main.py

# private agent: authentication ON; the key stays in Python, the browser gets
# a short-lived WebRTC token
ELEVENLABS_AGENT_ID=agent_... ELEVENLABS_API_KEY=sk_... python3 main.py
```

If the agent has an **allowlist** instead of authentication, add both
`localhost:8931` and `127.0.0.1:8931` in the agent's **Security** tab. A
blocked origin fails at `startSession()` and appears in the dock as a
connection error.

`GET /api/voice/config` tells the dock which mode it is in. It never returns
the API key. In token mode the browser calls `POST /api/voice/session`, which
is limited to six requests per minute per client and mints the token through
`GET https://api.elevenlabs.io/v1/convai/conversation/token`.

## 4. Try it

Open `http://127.0.0.1:8931/dashboard`, click the chat bubble at the bottom
right, allow the microphone, then:

- “Show me the loud coughs” → `highlight_findings`
- “Open the evidence for the sound at three in the morning” → `show_evidence`
- “Zoom to two until three am” → `show_timeline`
- “Summarise tonight” → `open_summary`
- “Open P-014 on 1 October” → `open_record`
- “Show the major sounds” → `show_key_sounds`
- “Show the cough trend” → `show_charts`

The dock shows what the agent did after every successful call. If a call is
rejected, the dock shows the validation message and the UI does not change.

## Privacy

The microphone stream goes to ElevenLabs while the session is open. The
recordings, clips and scores in this app stay on the machine. The dock states
this on screen; do not enable voice where that trade-off is unacceptable.
