import type { Dispatch } from "react";

import { clock, fmt, labelOf } from "../format";
import { keyEvents, nearestEvent } from "../state/selectors";
import type { Action, State } from "../state/store";
import type { ChartName, Lane, SummaryScope, ViewName } from "../types";
import { scrollToSection } from "../ui/scroll";
import { LANE_VALUES } from "./toolSpecs";
import { NICE } from "../constants";

export interface ToolActions {
  openRecord: (options: {
    patientId?: string;
    caseId?: string;
    date?: string;
    reveal?: boolean;
  }) => Promise<boolean>;
  loadWhy: (eventId: string) => Promise<void>;
}

export interface ToolContext {
  getState: () => State;
  dispatch: Dispatch<Action>;
  actions: ToolActions;
}

export type ToolHandler = (params: Record<string, unknown>) => Promise<string>;

const VIEW_VALUES: ViewName[] = ["overview", "timeline", "findings", "evidence"];
const CHART_VALUES: ChartName[] = ["calendar", "trend", "hours"];

const asString = (value: unknown): string | null => (typeof value === "string" ? value : null);
const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const VIEW_TARGET: Record<ViewName, string> = {
  overview: "record-top",
  timeline: "strip-card",
  findings: "findings",
  evidence: "evidence-panel",
};

const CHART_TARGET: Record<ChartName, string> = {
  calendar: "calendar-panel",
  trend: "trend-panel",
  hours: "hours-panel",
};

function failure(context: ToolContext, message: string): string {
  context.dispatch({ type: "TOAST", text: message, kind: "error" });
  return `Could not do that: ${message}`;
}

export function buildClientTools(context: ToolContext): Record<string, ToolHandler> {
  const { dispatch, getState } = context;

  const handlers: Record<string, ToolHandler> = {
    switch_view: async (params) => {
      const requested = asString(params.view);
      if (!requested || !VIEW_VALUES.includes(requested as ViewName)) {
        return failure(context, `view must be one of ${VIEW_VALUES.join(", ")}`);
      }
      const view = requested as ViewName;
      dispatch({ type: "SET_VIEW", view });
      scrollToSection(VIEW_TARGET[view]);
      return `Moved to the ${view} view.`;
    },

    show_timeline: async (params) => {
      const state = getState();
      if (!state.caseData) return failure(context, "no recording is open");
      const duration = Math.max(state.caseData.duration_s, 1);
      const from = asNumber(params.from_s) ?? 0;
      const to = asNumber(params.to_s) ?? duration;
      if (from < 0 || to <= from) {
        return failure(context, "from_s must be at least 0 and to_s must be greater than from_s");
      }
      const t0 = Math.min(from, Math.max(0, duration - 0.5));
      const t1 = Math.min(Math.max(to, t0 + 0.5), duration);
      dispatch({ type: "SET_TIMELINE", t0, t1 });
      dispatch({ type: "SET_VIEW", view: "timeline" });
      scrollToSection("strip-card");
      return `Timeline showing ${clock(t0)} to ${clock(t1)} of ${fmt(duration)}.`;
    },

    open_summary: async (params) => {
      const scope: SummaryScope = asString(params.scope) === "patient" ? "patient" : "night";
      dispatch({ type: "OPEN_SUMMARY", scope });
      return `Opened the ${scope === "patient" ? "record-wide" : "night"} screening summary.`;
    },

    show_evidence: async (params) => {
      const state = getState();
      if (!state.caseData) return failure(context, "no recording is open");
      const events = state.caseData.events;
      if (!events.length) return failure(context, "this recording has no detected sounds");

      const requestedId = asString(params.event_id);
      const requestedTime = asNumber(params.time_s);
      let event: (typeof events)[number] | null = null;
      if (requestedId) {
        event = events.find((entry) => entry.id === requestedId) ?? null;
        if (!event) return failure(context, `no event with id ${requestedId}`);
      } else if (requestedTime !== null) {
        event = nearestEvent(events, requestedTime);
      } else if (state.selectedId) {
        event = events.find((entry) => entry.id === state.selectedId) ?? null;
      }
      if (!event) event = [...events].sort((a, b) => b.peak - a.peak)[0];

      if (state.filter && state.filter !== event.label) {
        dispatch({ type: "SET_FILTER", label: null });
      }
      dispatch({ type: "SELECT", id: event.id });
      dispatch({ type: "SET_VIEW", view: "evidence" });
      await context.actions.loadWhy(event.id);
      scrollToSection("evidence-panel");
      return `${labelOf(event)} at ${clock(event.start_s)}, peak ${event.peak.toFixed(2)}. Evidence is open.`;
    },

    show_key_sounds: async () => {
      const state = getState();
      if (!state.caseData) return failure(context, "no recording is open");
      const key = keyEvents(state.caseData, 6);
      if (!key.length) return failure(context, "this recording has no detected sounds");
      dispatch({ type: "SET_VIEW", view: "timeline" });
      scrollToSection("key-sounds");
      const top = key[0];
      return `Showing the ${key.length} strongest sounds. ${labelOf(top)} at ${clock(top.start_s)} is highest, peak ${top.peak.toFixed(2)}.`;
    },

    show_charts: async (params) => {
      const requested = asString(params.chart);
      if (!requested || !CHART_VALUES.includes(requested as ChartName)) {
        return failure(context, `chart must be one of ${CHART_VALUES.join(", ")}`);
      }
      const chart = requested as ChartName;
      const highlightValue = asString(params.highlight);
      const highlight =
        highlightValue === "cough" || highlightValue === "snoring" ? highlightValue : null;
      dispatch({ type: "FOCUS_CHART", chart, highlight });
      dispatch({ type: "SET_VIEW", view: "overview" });
      scrollToSection(CHART_TARGET[chart]);
      return `Showing the ${chart === "hours" ? "hour-of-night" : chart} chart.`;
    },

    highlight_findings: async (params) => {
      const state = getState();
      if (!state.caseData) return failure(context, "no recording is open");

      const labelValue = asString(params.label);
      if (labelValue && !LANE_VALUES.includes(labelValue as Lane)) {
        return failure(context, `label must be one of ${LANE_VALUES.join(", ")}`);
      }
      const label = (labelValue as Lane | null) ?? null;

      const minimum = asNumber(params.min_peak);
      if (minimum !== null && (minimum < 0 || minimum > 1)) {
        return failure(context, "min_peak must be between 0 and 1");
      }
      const limitValue = asNumber(params.limit) ?? 10;
      const limit = Math.max(1, Math.min(50, Math.round(limitValue)));

      const matches = state.caseData.events.filter(
        (event) =>
          (!label || event.label === label) &&
          (minimum === null || event.peak >= minimum),
      );
      const ids = [...matches]
        .sort((a, b) => b.peak - a.peak)
        .slice(0, limit)
        .map((event) => event.id);

      dispatch({ type: "HIGHLIGHT", ids, label });
      dispatch({ type: "SET_VIEW", view: "findings" });
      scrollToSection("findings");

      if (!matches.length) {
        const name = label ? NICE[label].toLowerCase() : "sounds";
        return `No ${name}${minimum !== null ? ` above ${minimum}` : ""} in this recording.`;
      }
      const name = label ? NICE[label].toLowerCase() : "sound";
      return `Showing ${matches.length} ${name}${matches.length === 1 ? "" : "s"}${
        minimum !== null ? ` at or above ${minimum}` : ""
      }; ${ids.length} highlighted in the findings list.`;
    },

    open_record: async (params) => {
      const state = getState();
      const patientId = asString(params.patient_id) ?? undefined;
      const date = asString(params.date) ?? undefined;
      const caseId = asString(params.case_id) ?? undefined;

      if (patientId && !state.patients.some((patient) => patient.id === patientId)) {
        return failure(context, `no patient with id ${patientId}`);
      }
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return failure(context, "date must be YYYY-MM-DD");
      }
      if (!patientId && !state.patient && !state.caseData?.patient_id) {
        return failure(context, "no patient is open and no patient_id was given");
      }

      const opened = await context.actions.openRecord({ patientId, date, caseId });
      if (!opened) return failure(context, "that record could not be opened");
      dispatch({ type: "SET_VIEW", view: "overview" });
      scrollToSection("record-top");

      const patient = patientId
        ? state.patients.find((entry) => entry.id === patientId)?.label ?? patientId
        : state.patient?.patient.label ?? "the current patient";
      return `Opened ${patient}${date ? ` for ${date}` : ""}.`;
    },
  };

  // Every successful call announces itself, so the user sees what the agent did.
  return Object.fromEntries(
    Object.entries(handlers).map(([name, handler]) => [
      name,
      async (params: Record<string, unknown>) => {
        const message = await handler(params);
        if (!message.startsWith("Could not")) {
          dispatch({ type: "TOAST", text: message });
        }
        return message;
      },
    ]),
  );
}
