import { countByLabel, fmt, longDay } from "../format";
import type { AudioEvent, CaseData } from "../types";
import type { State } from "./store";

export const selectedEvent = (state: State): AudioEvent | null => {
  if (!state.caseData || !state.selectedId) return null;
  return state.caseData.events.find((event) => event.id === state.selectedId) ?? null;
};

export const countsOf = (caseData: CaseData | null): Record<string, number> =>
  caseData ? countByLabel(caseData.events) : {};

export const reviewedIds = (caseData: CaseData | null): Set<string> =>
  new Set((caseData?.reviews ?? []).map((review) => review.event_id));

export const filteredEvents = (state: State): AudioEvent[] => {
  if (!state.caseData) return [];
  return state.caseData.events.filter((event) => !state.filter || event.label === state.filter);
};

export const visibleEvents = (state: State): AudioEvent[] =>
  filteredEvents(state).slice(0, state.shown);

export const loudestEvents = (caseData: CaseData | null, limit = 3): AudioEvent[] =>
  [...(caseData?.events ?? [])].sort((a, b) => b.peak - a.peak).slice(0, limit);

// The short list a worker scans before the timeline: respiratory/relevant
// classes only, so a loud door or a conversation does not outrank a cough.
const KEY_LANES = new Set(["Cough", "Gasp", "Wheeze", "Snoring", "Breathing"]);

export const keyEvents = (caseData: CaseData | null, limit = 6): AudioEvent[] =>
  [...(caseData?.events ?? [])]
    .filter((event) => KEY_LANES.has(event.label))
    .sort((a, b) => b.peak - a.peak)
    .slice(0, limit);

export const nearestEvent = (events: AudioEvent[], time: number): AudioEvent | null => {
  let best: AudioEvent | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const event of events) {
    const middle = (event.start_s + event.end_s) / 2;
    const next = Math.abs(middle - time);
    if (next < distance) {
      best = event;
      distance = next;
    }
  }
  return best;
};

export const caseStatusLine = (state: State): string => {
  if (state.notice) return state.notice;
  if (state.booting) return "Looking for recorded nights…";
  if (!state.caseData) {
    return state.patients.length
      ? "Pick a patient to open their latest recorded night."
      : "Nothing has been scored yet.";
  }
  const c = state.caseData;
  if (c.status === "processing") return "Scoring on this machine. The page updates itself.";
  if (c.status === "failed") return `Could not process the file: ${c.error ?? "unknown error"}`;
  return c.events.length
    ? `${c.filename} · ${fmt(c.duration_s)} of audio · ${c.events.length} sounds above threshold`
    : `${c.filename} · no sounds crossed the threshold`;
};

export const nightTitle = (state: State): string => {
  const c = state.caseData;
  if (!c) return state.patients.length ? "Choose a patient" : "No recording loaded";
  if (!c.recorded_on) return c.filename;
  return `Night of ${longDay(c.recorded_on)}`;
};

export const currentNight = (state: State) =>
  state.patient?.nights.find((night) => night.case_id === state.caseData?.id) ?? null;
