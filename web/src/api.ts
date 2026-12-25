import type {
  CaseData,
  CaseListResponse,
  PatientDetail,
  PatientListResponse,
  Review,
  VoiceConfig,
  VoiceSession,
  WhyAnswer,
} from "./types";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function read<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(response.status, message);
  }
  return (await response.json()) as T;
}

export const api = {
  listPatients: async (): Promise<PatientListResponse> =>
    read<PatientListResponse>(await fetch("/api/patients")),

  listCases: async (): Promise<CaseListResponse> => read<CaseListResponse>(await fetch("/api/cases")),

  getPatient: async (id: string): Promise<PatientDetail> =>
    read<PatientDetail>(await fetch(`/api/patients/${encodeURIComponent(id)}`)),

  getCase: async (id: string): Promise<CaseData> =>
    read<CaseData>(await fetch(`/api/cases/${encodeURIComponent(id)}`)),

  uploadCase: async (file: File): Promise<{ id: string; status: string }> => {
    const response = await fetch(`/api/cases?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      body: file,
    });
    return read<{ id: string; status: string }>(response);
  },

  getWhy: async (caseId: string, eventId: string): Promise<WhyAnswer> => {
    // The static Cloudflare showcase answers from precomputed JSON files.
    try {
      const staticFile = await fetch(`/api/why/${encodeURIComponent(caseId)}.json`);
      if (staticFile.ok) {
        const answers = (await staticFile.json()) as Record<string, WhyAnswer>;
        if (answers[eventId]) return answers[eventId];
      }
    } catch {
      /* fall through to the live server */
    }
    const response = await fetch(
      `/api/cases/${encodeURIComponent(caseId)}/events/${encodeURIComponent(eventId)}/why`,
      { method: "POST" },
    );
    return read<WhyAnswer>(response);
  },

  postReview: async (
    caseId: string,
    eventId: string,
    verdict: "agree" | "disagree",
    note: string,
  ): Promise<Review> => {
    const response = await fetch(
      `/api/cases/${encodeURIComponent(caseId)}/events/${encodeURIComponent(eventId)}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verdict, note }),
      },
    );
    try {
      return await read<Review>(response);
    } catch (error) {
      // The static showcase has no write backend; show the review locally.
      const type = response.headers.get("content-type") ?? "";
      if (response.status === 404 || response.status === 405 || response.status >= 500 || type.includes("html")) {
        return { event_id: eventId, verdict, note, created_at: new Date().toISOString() };
      }
      throw error;
    }
  },

  voiceConfig: async (): Promise<VoiceConfig> => read<VoiceConfig>(await fetch("/api/voice/config")),

  voiceSession: async (): Promise<VoiceSession> => {
    const response = await fetch("/api/voice/session", { method: "POST" });
    return read<VoiceSession>(response);
  },

  exportUrl: (caseId: string): string => `/api/cases/${encodeURIComponent(caseId)}/export`,
};
