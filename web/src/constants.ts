import type { Lane } from "./types";

export const LANES: Lane[] = ["Cough", "Snoring", "Breathing", "Wheeze", "Gasp", "Speech", "other"];

/**
 * Sound labels are grouped into three families — alert, benign sleep sound,
 * context — and differ inside a family by tint only. That keeps the dashboard
 * near-monochrome while still separating a cough from a wheeze.
 */
export const COLORS: Record<Lane, string> = {
  Cough: "#b4441f",
  Gasp: "#cb6b3c",
  Wheeze: "#dfa173",
  Snoring: "#3f5e6b",
  Breathing: "#75919b",
  Speech: "#8a8d93",
  other: "#b0b3b8",
};

export const NICE: Record<Lane, string> = {
  Cough: "Cough",
  Snoring: "Snoring",
  Breathing: "Breathing",
  Wheeze: "Wheeze",
  Gasp: "Gasp",
  Speech: "Speech",
  other: "Unclassified",
};

/** Shared ink for the SVG charts and the canvas night strip. */
export const CHART = {
  accent: "#2563eb",
  ink: "#171717",
  inkSoft: "#404040",
  label: "#737373",
  grid: "#efefef",
  axis: "#d4d4d4",
  band: "#f7f7f7",
  wave: "#dcdcdc",
  waveAxis: "#c8c8c8",
  surface: "#ffffff",
  emptyCell: "#f5f5f5",
} as const;

export const UI_FONT = '"Inter Variable", Inter, ui-sans-serif, sans-serif';

export const PAGE = 200;

export const VIEWS: Array<{ id: "overview" | "timeline" | "findings" | "evidence"; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "timeline", label: "Timeline" },
  { id: "findings", label: "Findings" },
  { id: "evidence", label: "Evidence" },
];
