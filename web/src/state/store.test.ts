import { describe, expect, it } from "vitest";

import type { CaseData, PatientDetail, PatientSummary, Review } from "../types";
import { initialFrom, initialState, reducer } from "./store";

const caseData = {
  id: "abc12345", filename: "night.wav", created_at: "", duration_s: 3600,
  status: "done", error: null, peaks: [], peak_step_s: 1, thresholds: {},
  patient_id: "p014", recorded_on: "2026-10-20", model: null,
  events: [{
    id: "evt_0001", label: "Cough", start_s: 1, end_s: 2, peak: 0.8,
    mean: 0.6, threshold: 0.3, clip: null, detail: null, frames: [],
  }],
  reviews: [], patient: null,
} as CaseData;

const patient = {
  patient: {
    id: "p014", label: "P-014", age: 54, sex: "F", phc: null, village: null,
    referred: null, note: null, history: null, is_demo: 1, created_at: "",
  },
  nights: [], hours: [],
} as PatientDetail;

describe("reducer", () => {
  it("paints the inlined record on the first frame", () => {
    const summary = {
      id: "p014", label: "P-014", nights: 1, last_on: "2026-10-20",
      first_on: "2026-10-20", sounds: 1, coughs: 1, snoring: 0, spark: [1],
    } as unknown as PatientSummary;
    const booted = initialFrom({ patients: [summary], patient, caseData });
    expect(booted.booting).toBe(false);
    expect(booted.patients).toHaveLength(1);
    expect(booted.caseData?.id).toBe(caseData.id);
    expect(booted.patient?.patient.id).toBe(patient.patient.id);
    expect(booted.timeline).toEqual({ t0: 0, t1: 3600 });
  });

  it("keeps the boot request when nothing is inlined", () => {
    expect(initialFrom(null).booting).toBe(true);
  });

  it("opens a record at the whole-night window and clears the previous night", () => {
    const before = {
      ...initialState,
      selectedId: "evt_0001",
      filter: "Cough" as const,
      why: { headline: "old" } as never,
      summary: { open: true, scope: "patient" as const },
      view: "evidence" as const,
    };
    const after = reducer(before, { type: "OPEN_RECORD", patient, caseData });
    expect(after.caseData?.id).toBe(caseData.id);
    expect(after.view).toBe("overview");
    expect(after.selectedId).toBeNull();
    expect(after.filter).toBeNull();
    expect(after.why).toBeNull();
    expect(after.summary.open).toBe(false);
    expect(after.timeline).toEqual({ t0: 0, t1: 3600 });
  });

  it("keeps the timeline inside the recording", () => {
    const opened = reducer(initialState, { type: "OPEN_RECORD", patient, caseData });
    const after = reducer(opened, { type: "SET_TIMELINE", t0: 3500, t1: 9000 });
    expect(after.timeline).toEqual({ t0: 3500, t1: 3600 });
  });

  it("resets paging and highlights when the filter changes", () => {
    const before = { ...initialState, shown: 400, highlightIds: ["evt_0001"] };
    const after = reducer(before, { type: "SET_FILTER", label: "Cough" });
    expect(after.shown).toBe(200);
    expect(after.highlightIds).toEqual([]);
  });

  it("replaces a review for the same event instead of stacking it", () => {
    const opened = reducer(initialState, { type: "OPEN_RECORD", patient, caseData });
    const first: Review = { event_id: "evt_0001", verdict: "agree", note: "", created_at: "" };
    const second: Review = { event_id: "evt_0001", verdict: "disagree", note: "door", created_at: "" };
    const after = reducer(reducer(opened, { type: "ADD_REVIEW", review: first }), {
      type: "ADD_REVIEW", review: second,
    });
    expect(after.caseData?.reviews).toEqual([second]);
  });

  it("selecting a sound drops the previous explanation", () => {
    const before = { ...initialState, why: { headline: "old" } as never };
    const after = reducer(before, { type: "SELECT", id: "evt_0001" });
    expect(after.why).toBeNull();
  });
});
