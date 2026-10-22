import type { Lane } from "../types";

export const LANE_VALUES: Lane[] = [
  "Cough",
  "Snoring",
  "Breathing",
  "Wheeze",
  "Gasp",
  "Speech",
  "other",
];

export interface ToolParameter {
  type: "string" | "number" | "integer";
  description: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, ToolParameter>;
    required: string[];
  };
}

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: "switch_view",
    description:
      "Move the dashboard to one of its four views: the patient overview, the night timeline, the findings list, or the evidence panel. Use when the user asks to go somewhere or see a section.",
    parameters: {
      type: "object",
      properties: {
        view: {
          type: "string",
          description: "Which view to focus.",
          enum: ["overview", "timeline", "findings", "evidence"],
        },
      },
      required: ["view"],
    },
  },
  {
    name: "show_timeline",
    description:
      "Zoom the night timeline to a time window and scroll it into view. Times are seconds from the start of the recording. Omit both to fit the whole night.",
    parameters: {
      type: "object",
      properties: {
        from_s: { type: "number", description: "Start of the window in seconds, 0 or more.", minimum: 0 },
        to_s: { type: "number", description: "End of the window in seconds, greater than from_s.", minimum: 0 },
      },
      required: [],
    },
  },
  {
    name: "open_summary",
    description:
      "Open the deterministic screening summary for the current patient and night: counts by sound, nights on file, cough trend, reviewed count and the loudest sounds. Use for 'summarise', 'give me the overview', or 'what did we find'.",
    parameters: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          description: "Whether the summary is framed around tonight or the whole record.",
          enum: ["night", "patient"],
        },
      },
      required: [],
    },
  },
  {
    name: "show_evidence",
    description:
      "Select a detected sound and open its evidence: clip, score, threshold and the recorded reason it was flagged. Pass an event id when known, or a time in seconds to pick the nearest sound.",
    parameters: {
      type: "object",
      properties: {
        event_id: { type: "string", description: "Event id such as evt_0012. Prefer this when known." },
        time_s: { type: "number", description: "Time in seconds; the nearest sound is selected.", minimum: 0 },
      },
      required: [],
    },
  },
  {
    name: "show_key_sounds",
    description:
      "Open the key-sounds list for the current recording: the six strongest sounds, each with a playable clip, its time and score. Use for 'show me the major sounds', 'what should I listen to first', or 'pull up the flagged segments' when the user does not want to scrub the timeline.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    name: "show_charts",
    description:
      "Scroll to a patient history chart and optionally emphasise one series: the recording calendar, coughs per night, or when sounds happen by hour.",
    parameters: {
      type: "object",
      properties: {
        chart: {
          type: "string",
          description: "Which chart to show.",
          enum: ["calendar", "trend", "hours"],
        },
        highlight: {
          type: "string",
          description: "Optional series to emphasise on the cough trend.",
          enum: ["cough", "snoring"],
        },
      },
      required: ["chart"],
    },
  },
  {
    name: "highlight_findings",
    description:
      "Filter the findings list to a sound type and/or a minimum score, and highlight the strongest matches. Use for 'show me the coughs', 'which snores were loud', 'highlight anything above 0.8'.",
    parameters: {
      type: "object",
      properties: {
        label: {
          type: "string",
          description: "Sound type to keep. Omit to keep every type.",
          enum: LANE_VALUES,
        },
        min_peak: {
          type: "number",
          description: "Minimum peak score from 0 to 1. Omit for no score filter.",
          minimum: 0,
          maximum: 1,
        },
        limit: {
          type: "integer",
          description: "How many matching rows to highlight, 1 to 50. Default 10.",
          minimum: 1,
          maximum: 50,
        },
      },
      required: [],
    },
  },
  {
    name: "open_record",
    description:
      "Open another patient and/or another recorded night. Use when the user names a patient id or a date. Changing patient without a date opens their most recent night.",
    parameters: {
      type: "object",
      properties: {
        patient_id: { type: "string", description: "Patient id such as p014. Omit to stay on the current patient." },
        date: { type: "string", description: "Recording date in YYYY-MM-DD format. Omit to use the most recent night." },
        case_id: { type: "string", description: "Case id when already known; takes priority over date." },
      },
      required: [],
    },
  },
];
