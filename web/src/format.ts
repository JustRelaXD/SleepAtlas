import { NICE } from "./constants";
import type { AudioEvent } from "./types";

export const labelOf = (event: AudioEvent): string =>
  event.label === "other" && event.detail ? event.detail : NICE[event.label] ?? event.label;

export const fmt = (seconds: number): string => {
  if (seconds < 1) return "0s";
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const m = Math.floor(seconds / 60);
  const sec = Math.round(seconds % 60);
  if (m < 60) return `${m}m ${String(sec).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
};

export const clock = (seconds: number): string => {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};

export const parseDay = (iso: string): Date => new Date(`${iso}T12:00:00`);

export const longDay = (iso: string): string =>
  parseDay(iso).toLocaleDateString(undefined, { day: "numeric", month: "long" });

export const shortDay = (iso: string): string =>
  parseDay(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export const mrn = (id: string): string =>
  id.toUpperCase().replace(/^P(\d+)$/, "P-$1");

export const isoDay = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const shiftDay = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

export const countByLabel = (events: AudioEvent[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  events.forEach((event) => {
    counts[event.label] = (counts[event.label] || 0) + 1;
  });
  return counts;
};
