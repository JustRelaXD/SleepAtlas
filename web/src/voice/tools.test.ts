import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/scroll", () => ({ scrollToSection: vi.fn() }));

import { initialState, type Action, type State } from "../state/store";
import type { AudioEvent, CaseData, PatientDetail, PatientSummary } from "../types";
import { TOOL_SPECS } from "./toolSpecs";
import { buildClientTools } from "./tools";

const event = (id: string, label: AudioEvent["label"], peak: number, start: number): AudioEvent => ({
  id,
  label,
  start_s: start,
  end_s: start + 1.5,
  peak,
  mean: peak * 0.8,
  threshold: 0.3,
  clip: null,
  detail: null,
  frames: [peak],
});

const events = [
  event("evt_0001", "Cough", 0.9, 10),
  event("evt_0002", "Cough", 0.4, 120),
  event("evt_0003", "Snoring", 0.8, 300),
  event("evt_0004", "Snoring", 0.5, 900),
];

const caseData = {
  id: "abc12345",
  filename: "night.wav",
  created_at: "",
  duration_s: 3600,
  status: "done",
  error: null,
  peaks: [],
  peak_step_s: 1,
  thresholds: {},
  patient_id: "p014",
  recorded_on: "2026-10-20",
  model: "synthetic (demo)",
  events,
  reviews: [],
  patient: null,
} as CaseData;

const patient = {
  patient: {
    id: "p014", label: "P-014", age: 54, sex: "F", phc: "Kolar PHC",
    village: "Budikote", referred: null, note: null, history: null,
    is_demo: 1, created_at: "",
  },
  nights: [],
  hours: [],
} as PatientDetail;

const summary = {
  id: "p014", label: "P-014", age: 54, sex: "F", phc: "Kolar PHC",
  village: "Budikote", referred: null, note: null, history: null,
  is_demo: 1, created_at: "", nights: 1, last_on: "2026-10-20",
  first_on: "2026-10-20", sounds: 4, coughs: 2, snoring: 2, spark: [2],
} as PatientSummary;

function harness(overrides: Partial<State> = {}) {
  const state: State = {
    ...initialState,
    booting: false,
    patients: [summary],
    patient,
    caseData,
    timeline: { t0: 0, t1: 3600 },
    ...overrides,
  };
  const actions: Action[] = [];
  const dispatch = (action: Action) => { actions.push(action); };
  const openRecord = vi.fn(async () => true);
  const loadWhy = vi.fn(async () => undefined);
  const tools = buildClientTools({ getState: () => state, dispatch, actions: { openRecord, loadWhy } });
  return { state, actions, tools, openRecord, loadWhy };
}

describe("tool registry", () => {
  it("registers exactly the tools in the shared spec", () => {
    const { tools } = harness();
    expect(Object.keys(tools).sort()).toEqual(TOOL_SPECS.map((spec) => spec.name).sort());
  });

  it("matches the JSON published for the ElevenLabs dashboard", () => {
    const published = JSON.parse(
      readFileSync(new URL("../../../elevenlabs/tools.json", import.meta.url), "utf8"),
    );
    expect(published).toEqual(TOOL_SPECS);
  });

  it("describes every tool and its parameters", () => {
    for (const spec of TOOL_SPECS) {
      expect(spec.description.length).toBeGreaterThan(30);
      expect(spec.parameters.type).toBe("object");
      expect(Array.isArray(spec.parameters.required)).toBe(true);
      for (const [name, parameter] of Object.entries(spec.parameters.properties)) {
        expect(parameter.description.length, `${spec.name}.${name}`).toBeGreaterThan(10);
      }
    }
  });
});

describe("tool handlers", () => {
  it("rejects an unknown view without changing state", async () => {
    const { tools, actions } = harness();
    const result = await tools.switch_view({ view: "settings" });
    expect(result).toContain("Could not");
    expect(actions.filter((action) => action.type === "SET_VIEW")).toHaveLength(0);
  });

  it("switches view through the reducer", async () => {
    const { tools, actions } = harness();
    const result = await tools.switch_view({ view: "findings" });
    expect(result).toContain("findings");
    expect(actions).toContainEqual({ type: "SET_VIEW", view: "findings" });
  });

  it("filters and highlights the strongest matching rows", async () => {
    const { tools, actions } = harness();
    const result = await tools.highlight_findings({ label: "Cough", min_peak: 0.5, limit: 5 });
    expect(result).toContain("Showing 1 cough");
    const highlight = actions.find((action) => action.type === "HIGHLIGHT");
    expect(highlight).toEqual({ type: "HIGHLIGHT", ids: ["evt_0001"], label: "Cough" });
  });

  it("returns no matches without inventing one", async () => {
    const { tools } = harness();
    const result = await tools.highlight_findings({ label: "Wheeze" });
    expect(result).toContain("No wheeze");
  });

  it("rejects a score outside the schema range", async () => {
    const { tools, actions } = harness();
    const result = await tools.highlight_findings({ min_peak: 4 });
    expect(result).toContain("Could not");
    expect(actions.some((action) => action.type === "HIGHLIGHT")).toBe(false);
  });

  it("selects the nearest sound and loads its evidence", async () => {
    const { tools, actions, loadWhy } = harness();
    const result = await tools.show_evidence({ time_s: 310 });
    expect(result).toContain("Snoring");
    expect(actions).toContainEqual({ type: "SELECT", id: "evt_0003" });
    expect(actions).toContainEqual({ type: "SET_VIEW", view: "evidence" });
    expect(loadWhy).toHaveBeenCalledWith("evt_0003");
  });

  it("clears a filter that would hide the selected sound", async () => {
    const { tools, actions } = harness({ filter: "Cough" });
    await tools.show_evidence({ event_id: "evt_0003" });
    expect(actions).toContainEqual({ type: "SET_FILTER", label: null });
    expect(actions).toContainEqual({ type: "SELECT", id: "evt_0003" });
  });

  it("rejects an event id that is not in the open night", async () => {
    const { tools, actions, loadWhy } = harness();
    const result = await tools.show_evidence({ event_id: "evt_9999" });
    expect(result).toContain("no event");
    expect(actions.some((action) => action.type === "SELECT")).toBe(false);
    expect(loadWhy).not.toHaveBeenCalled();
  });

  it("clamps a timeline request to the recording", async () => {
    const { tools, actions } = harness();
    await tools.show_timeline({ from_s: 3000, to_s: 9000 });
    const timeline = actions.find((action) => action.type === "SET_TIMELINE");
    expect(timeline).toEqual({ type: "SET_TIMELINE", t0: 3000, t1: 3600 });
  });

  it("pulls up the key-sounds list for the open recording", async () => {
    const { tools, actions } = harness();
    const result = await tools.show_key_sounds({});
    expect(result).toContain("strongest sounds");
    expect(result).toContain("Cough");
    expect(actions).toContainEqual({ type: "SET_VIEW", view: "timeline" });
  });

  it("refuses key sounds when nothing is open", async () => {
    const { tools, actions } = harness({ caseData: null });
    const result = await tools.show_key_sounds({});
    expect(result).toContain("Could not");
    expect(actions.some((action) => action.type === "SET_VIEW")).toBe(false);
  });

  it("opens the summary with the requested scope", async () => {
    const { tools, actions } = harness();
    await tools.open_summary({ scope: "patient" });
    expect(actions).toContainEqual({ type: "OPEN_SUMMARY", scope: "patient" });
  });

  it("opens another patient and night", async () => {
    const { tools, openRecord } = harness();
    const result = await tools.open_record({ patient_id: "p014", date: "2026-10-01" });
    expect(result).toContain("P-014");
    expect(openRecord).toHaveBeenCalledWith({
      patientId: "p014",
      date: "2026-10-01",
      caseId: undefined,
    });
  });

  it("refuses an unknown patient before calling the loader", async () => {
    const { tools, openRecord, actions } = harness();
    const result = await tools.open_record({ patient_id: "nope" });
    expect(result).toContain("Could not");
    expect(openRecord).not.toHaveBeenCalled();
    expect(actions.some((action) => action.type === "TOAST" && action.kind === "error")).toBe(true);
  });

  it("refuses a malformed date", async () => {
    const { tools, openRecord } = harness();
    const result = await tools.open_record({ date: "20/10/2026" });
    expect(result).toContain("YYYY-MM-DD");
    expect(openRecord).not.toHaveBeenCalled();
  });
});
