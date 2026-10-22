export type Lane = "Cough" | "Snoring" | "Breathing" | "Wheeze" | "Gasp" | "Speech" | "other";

export type ViewName = "overview" | "timeline" | "findings" | "evidence";
export type ChartName = "calendar" | "trend" | "hours";
export type SummaryScope = "night" | "patient";

export interface PatientRecord {
  id: string;
  label: string;
  age: number | null;
  sex: string | null;
  phc: string | null;
  village: string | null;
  referred: string | null;
  note: string | null;
  history: string | null;
  is_demo: number;
  created_at: string;
}

export interface NightSummary {
  case_id: string;
  filename: string;
  recorded_on: string;
  duration_s: number;
  total: number;
  coughs: number;
  counts: Record<string, number>;
}

export interface PatientSummary extends PatientRecord {
  nights: number;
  last_on: string | null;
  first_on: string | null;
  sounds: number;
  coughs: number;
  snoring: number;
  spark: number[];
}

export interface PatientDetail {
  patient: PatientRecord;
  nights: NightSummary[];
  hours: Array<Record<string, number>>;
}

export interface AudioEvent {
  id: string;
  label: Lane;
  start_s: number;
  end_s: number;
  peak: number;
  mean: number;
  threshold: number;
  clip: string | null;
  detail: string | null;
  frames: number[];
}

export interface Review {
  event_id: string;
  verdict: "agree" | "disagree";
  note: string;
  created_at: string;
}

export interface CaseData {
  id: string;
  filename: string;
  created_at: string;
  duration_s: number;
  status: "processing" | "done" | "failed";
  error: string | null;
  peaks: number[];
  peak_step_s: number;
  thresholds: Record<string, number>;
  patient_id: string | null;
  recorded_on: string | null;
  model: string | null;
  events: AudioEvent[];
  reviews: Review[];
  patient: PatientRecord | null;
}

export interface WhyEvidence {
  event_id: string;
  start_s: number;
  end_s: number;
  peak_score: number;
  mean_score: number;
  threshold: number;
  frames_above_threshold: number;
  model: string;
}

export interface WhyAnswer {
  headline: string;
  observed: string;
  possible: Array<{ name: string; status: string; note: string }>;
  limits: string[];
  next_steps: string[];
  unvalidated: boolean;
  evidence: WhyEvidence;
}

export interface VoiceConfig {
  configured: boolean;
  mode: "public" | "token" | "none";
  agent_id: string | null;
  reason?: string;
}

export interface VoiceSession {
  conversation_token: string;
}

export interface PatientListResponse {
  patients: PatientSummary[];
}

export interface CaseListResponse {
  cases: Array<Pick<CaseData, "id" | "filename" | "created_at" | "duration_s" | "status" | "patient_id" | "recorded_on">>;
}
