import { PAGE } from "../constants";
import type {
  CaseData,
  ChartName,
  Lane,
  PatientDetail,
  PatientSummary,
  Review,
  SummaryScope,
  ViewName,
  WhyAnswer,
} from "../types";

export interface Toast {
  id: number;
  text: string;
  kind: "info" | "error";
}

export interface State {
  booting: boolean;
  patients: PatientSummary[];
  patient: PatientDetail | null;
  caseData: CaseData | null;
  notice: string | null;
  busy: boolean;
  view: ViewName;
  timeline: { t0: number; t1: number };
  selectedId: string | null;
  filter: Lane | null;
  shown: number;
  focusChart: ChartName | null;
  chartHighlight: "cough" | "snoring" | null;
  highlightIds: string[];
  summary: { open: boolean; scope: SummaryScope };
  why: WhyAnswer | null;
  whyLoading: boolean;
  voiceError: string | null;
  toast: Toast | null;
}

/**
 * The dashboard is served with its first record already inlined (see
 * `dashboard_bootstrap` in main.py), so the first frame is the real roster and
 * night instead of an empty workspace waiting on three round trips. The shape
 * matches what the API returns; it can be absent (dev server, unseeded clone),
 * in which case the client boots the old way.
 */
export interface Bootstrap {
  patients: PatientSummary[];
  patient: PatientDetail | null;
  caseData: CaseData | null;
}

declare global {
  interface Window {
    __SLEEPATLAS_BOOT__?: Bootstrap | null;
  }
}

export function readBootstrap(): Bootstrap | null {
  if (typeof window === "undefined") return null;
  const boot = window.__SLEEPATLAS_BOOT__;
  if (!boot || !Array.isArray(boot.patients)) return null;
  return boot;
}

export const initialState: State = {
  booting: true,
  patients: [],
  patient: null,
  caseData: null,
  notice: null,
  busy: false,
  view: "overview",
  timeline: { t0: 0, t1: 1 },
  selectedId: null,
  filter: null,
  shown: PAGE,
  focusChart: null,
  chartHighlight: null,
  highlightIds: [],
  summary: { open: false, scope: "night" },
  why: null,
  whyLoading: false,
  voiceError: null,
  toast: null,
};

export function initialFrom(boot: Bootstrap | null): State {
  if (!boot) return initialState;
  const base: State = { ...initialState, booting: false, patients: boot.patients };
  if (!boot.caseData) return base;
  return {
    ...base,
    patient: boot.patient,
    caseData: boot.caseData,
    timeline: { t0: 0, t1: Math.max(boot.caseData.duration_s, 1) },
  };
}

export type Action =
  | { type: "BOOTED"; patients: PatientSummary[] }
  | { type: "SET_PATIENTS"; patients: PatientSummary[] }
  | { type: "OPEN_RECORD"; patient: PatientDetail; caseData: CaseData }
  | { type: "OPEN_CASE"; caseData: CaseData; patient: PatientDetail | null }
  | { type: "SET_NOTICE"; notice: string | null }
  | { type: "SET_BUSY"; busy: boolean }
  | { type: "SET_VIEW"; view: ViewName }
  | { type: "SET_TIMELINE"; t0: number; t1: number }
  | { type: "SELECT"; id: string | null }
  | { type: "SET_FILTER"; label: Lane | null }
  | { type: "SHOW_MORE" }
  | { type: "FOCUS_CHART"; chart: ChartName | null; highlight?: "cough" | "snoring" | null }
  | { type: "HIGHLIGHT"; ids: string[]; label: Lane | null }
  | { type: "OPEN_SUMMARY"; scope: SummaryScope }
  | { type: "CLOSE_SUMMARY" }
  | { type: "SET_WHY"; why: WhyAnswer | null }
  | { type: "WHY_LOADING"; loading: boolean }
  | { type: "ADD_REVIEW"; review: Review }
  | { type: "VOICE_ERROR"; message: string | null }
  | { type: "TOAST"; text: string; kind?: "info" | "error" }
  | { type: "CLEAR_TOAST"; id: number }
  | { type: "START_UPLOAD"; filename: string }
  | { type: "RESET" };

const clearNight = {
  selectedId: null,
  filter: null,
  shown: PAGE,
  focusChart: null,
  chartHighlight: null,
  highlightIds: [] as string[],
  why: null,
  whyLoading: false,
  summary: { open: false, scope: "night" as SummaryScope },
};

const opened = (state: State, caseData: CaseData, patient: PatientDetail | null): State => ({
  ...state,
  ...clearNight,
  booting: false,
  busy: false,
  notice: null,
  patient,
  caseData,
  view: "overview" as ViewName,
  timeline: { t0: 0, t1: Math.max(caseData.duration_s, 1) },
});

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "BOOTED":
      return { ...state, booting: false, patients: action.patients };

    case "SET_PATIENTS":
      return { ...state, patients: action.patients };

    case "OPEN_RECORD":
      return opened(state, action.caseData, action.patient);

    case "OPEN_CASE":
      return opened(state, action.caseData, action.patient);

    case "SET_NOTICE":
      return { ...state, notice: action.notice };

    case "SET_BUSY":
      return { ...state, busy: action.busy };

    case "SET_VIEW":
      return { ...state, view: action.view };

    case "SET_TIMELINE": {
      const duration = Math.max(state.caseData?.duration_s ?? 1, 1);
      const t0 = Math.max(0, Math.min(action.t0, duration - 0.5));
      const t1 = Math.max(t0 + 0.5, Math.min(action.t1, duration));
      return { ...state, timeline: { t0, t1 } };
    }

    case "SELECT":
      return { ...state, selectedId: action.id, why: null, whyLoading: false };

    case "SET_FILTER":
      return { ...state, filter: action.label, shown: PAGE, highlightIds: [] };

    case "SHOW_MORE":
      return { ...state, shown: state.shown + PAGE };

    case "FOCUS_CHART":
      return {
        ...state,
        focusChart: action.chart,
        chartHighlight: action.highlight ?? null,
      };

    case "HIGHLIGHT":
      return {
        ...state,
        filter: action.label,
        highlightIds: action.ids,
        shown: PAGE,
      };

    case "OPEN_SUMMARY":
      return { ...state, summary: { open: true, scope: action.scope } };

    case "CLOSE_SUMMARY":
      return { ...state, summary: { ...state.summary, open: false } };

    case "SET_WHY":
      return { ...state, why: action.why, whyLoading: false };

    case "WHY_LOADING":
      return { ...state, whyLoading: action.loading };

    case "ADD_REVIEW": {
      if (!state.caseData) return state;
      const reviews = state.caseData.reviews.filter(
        (review) => review.event_id !== action.review.event_id,
      );
      return {
        ...state,
        caseData: { ...state.caseData, reviews: [...reviews, action.review] },
      };
    }

    case "VOICE_ERROR":
      return { ...state, voiceError: action.message };

    case "TOAST":
      return {
        ...state,
        toast: { id: Date.now(), text: action.text, kind: action.kind ?? "info" },
      };

    case "CLEAR_TOAST":
      return state.toast?.id === action.id ? { ...state, toast: null } : state;

    case "START_UPLOAD":
      return {
        ...state,
        ...clearNight,
        patient: null,
        caseData: null,
        view: "overview",
        timeline: { t0: 0, t1: 1 },
        notice: `Uploading ${action.filename}…`,
        busy: true,
        booting: false,
      };

    case "RESET":
      return { ...initialState, booting: false };

    default:
      return state;
  }
}
