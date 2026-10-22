import { useCallback, useEffect, useRef, useState } from "react";

import { CHART, COLORS, UI_FONT } from "../constants";
import { clock, fmt, labelOf } from "../format";
import type { AudioEvent, CaseData, Lane } from "../types";

const WAVE_H = 78;
const BAND_TOP = 92;
const ROW_H = 13;
const ROW_GAP = 3;
const ROWS = 3;
const AXIS_TOP = BAND_TOP + ROWS * (ROW_H + ROW_GAP) + 6;

interface Hitbox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  event: AudioEvent;
}

function packRows(events: AudioEvent[]): Map<string, number> {
  const ends: number[] = [];
  const rows = new Map<string, number>();
  for (const event of events) {
    let row = ends.findIndex((end) => event.start_s >= end - 0.001);
    if (row === -1) {
      if (ends.length < ROWS) {
        row = ends.length;
        ends.push(event.end_s);
      } else {
        row = ROWS - 1;
        ends[row] = Math.max(ends[row], event.end_s);
      }
    } else {
      ends[row] = event.end_s;
    }
    rows.set(event.id, row);
  }
  return rows;
}

export function NightStrip({ data, view, selectedId, playingId, filter, onSelect, onViewChange }: {
  data: CaseData | null;
  view: { t0: number; t1: number };
  selectedId: string | null;
  playingId: string | null;
  filter: Lane | null;
  onSelect: (event: AudioEvent) => void;
  onViewChange: (t0: number, t1: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitboxes = useRef<Hitbox[]>([]);
  const hoverX = useRef<number | null>(null);
  const dragging = useRef<{ x: number; t0: number; moved: boolean; width: number } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  // The canvas draws whatever window `viewRef` holds. A prop change tweens it
  // there; direct gestures (wheel, drag) write straight through so they stay
  // under the finger.
  const viewRef = useRef(view);
  const frameRef = useRef<number | null>(null);
  const settleUntil = useRef(0);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const update = () =>
      setSize({ width: element.clientWidth, height: Math.max(140, element.clientHeight) });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.width) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size.width * dpr) || canvas.height !== Math.round(size.height * dpr)) {
      canvas.width = Math.round(size.width * dpr);
      canvas.height = Math.round(size.height * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = size.width;
    const H = size.height;
    ctx.clearRect(0, 0, W, H);
    hitboxes.current = [];

    if (!data) {
      ctx.fillStyle = CHART.label;
      ctx.font = `500 13px ${UI_FONT}`;
      ctx.textAlign = "center";
      ctx.fillText("The night strip appears once a recording has been scored.", W / 2, H / 2);
      ctx.textAlign = "left";
      return;
    }

    const shown = viewRef.current;
    const span = Math.max(0.001, shown.t1 - shown.t0);
    const pps = W / span;
    const mid = WAVE_H / 2;
    const selected = data.events.find((event) => event.id === selectedId) ?? null;

    const candidates = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
    const tick = candidates.find((candidate) => candidate * pps > 84) || 3600;
    ctx.strokeStyle = CHART.grid;
    ctx.lineWidth = 1;
    for (let t = Math.ceil(shown.t0 / tick) * tick; t <= shown.t1; t += tick) {
      const x = Math.round((t - shown.t0) * pps) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, mid - 30);
      ctx.lineTo(x, AXIS_TOP);
      ctx.stroke();
    }

    const peaks = data.peaks || [];
    const step = data.peak_step_s || 0.1;
    ctx.fillStyle = CHART.wave;
    for (let x = 0; x < W; x += 1) {
      const t = shown.t0 + x / pps;
      const i0 = Math.max(0, Math.floor(t / step));
      const i1 = Math.min(peaks.length, Math.ceil((t + 1 / pps) / step));
      let value = 0;
      for (let i = i0; i < i1; i += 1) value = Math.max(value, peaks[i]);
      const h = Math.min(1, Math.max(0, value)) * (WAVE_H * 0.46);
      if (h > 0.4) ctx.fillRect(x, mid - h, 1, h * 2);
    }
    ctx.strokeStyle = CHART.waveAxis;
    ctx.beginPath();
    ctx.moveTo(0, mid + 0.5);
    ctx.lineTo(W, mid + 0.5);
    ctx.stroke();

    ctx.fillStyle = CHART.band;
    ctx.fillRect(0, BAND_TOP - 4, W, ROWS * (ROW_H + ROW_GAP) + 2);

    const ordered = [...data.events].sort((a, b) => a.start_s - b.start_s);
    const rows = packRows(ordered);
    for (const event of ordered) {
      const row = rows.get(event.id) ?? 0;
      const x0 = (event.start_s - shown.t0) * pps;
      const x1 = (event.end_s - shown.t0) * pps;
      if (x1 < -4 || x0 > W + 4) continue;
      const y = BAND_TOP + row * (ROW_H + ROW_GAP);
      const width = Math.max(3, x1 - Math.max(0, x0));
      const x = Math.max(0, x0);
      const isPlaying = playingId === event.id;
      const dimmed =
        (filter && event.label !== filter) ||
        (selected && selected.id !== event.id && !isPlaying);
      const isSelected = selected?.id === event.id;

      if (isPlaying) {
        // A faint column from the waveform down through the lanes says where in
        // the night the clip comes from, even when the event itself is seconds
        // wide. The ring below marks the exact segment.
        ctx.fillStyle = "rgba(37,99,235,.10)";
        ctx.fillRect(x, 0, width, BAND_TOP + ROWS * (ROW_H + ROW_GAP) + 2);
      }

      ctx.globalAlpha = dimmed ? 0.24 : 0.92;
      ctx.fillStyle = COLORS[event.label] || COLORS.other;
      ctx.beginPath();
      const radius = Math.min(3, width / 2);
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + width, y, x + width, y + ROW_H, radius);
      ctx.arcTo(x + width, y + ROW_H, x, y + ROW_H, radius);
      ctx.arcTo(x, y + ROW_H, x, y, radius);
      ctx.arcTo(x, y, x + width, y, radius);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      if (isSelected) {
        ctx.strokeStyle = CHART.accent;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - 1, y - 1.5, width + 2, ROW_H + 3);
      }
      if (isPlaying) {
        ctx.strokeStyle = CHART.accent;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 1.5, y - 2, width + 3, ROW_H + 4);
      }
      if (width > 70 && !dimmed) {
        ctx.fillStyle = "rgba(255,255,255,.92)";
        ctx.font = `500 10px ${UI_FONT}`;
        ctx.fillText(labelOf(event).slice(0, Math.floor((width - 12) / 5.6)), x + 6, y + ROW_H / 2 + 3.5);
      }
      hitboxes.current.push({ x0: x, x1: x + width, y0: y - 3, y1: y + ROW_H + 3, event });
    }

    ctx.strokeStyle = CHART.axis;
    ctx.beginPath();
    ctx.moveTo(0, AXIS_TOP + 0.5);
    ctx.lineTo(W, AXIS_TOP + 0.5);
    ctx.stroke();
    ctx.fillStyle = CHART.label;
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
    for (let t = Math.ceil(shown.t0 / tick) * tick; t <= shown.t1; t += tick) {
      const x = Math.round((t - shown.t0) * pps) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, AXIS_TOP);
      ctx.lineTo(x, AXIS_TOP + 4);
      ctx.stroke();
      ctx.fillText(t >= 3600 ? clock(t) : fmt(t), x + 4, AXIS_TOP + 15);
    }

    if (hoverX.current !== null && hoverX.current >= 0 && hoverX.current <= W) {
      ctx.strokeStyle = "rgba(37,99,235,.28)";
      ctx.beginPath();
      ctx.moveTo(Math.round(hoverX.current) + 0.5, 0);
      ctx.lineTo(Math.round(hoverX.current) + 0.5, AXIS_TOP);
      ctx.stroke();
      const t = shown.t0 + hoverX.current / pps;
      const text = clock(t);
      ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
      const width = ctx.measureText(text).width + 10;
      const bx = Math.min(W - width - 2, Math.max(2, hoverX.current + 6));
      ctx.fillStyle = CHART.surface;
      ctx.fillRect(bx, 2, width, 16);
      ctx.strokeStyle = CHART.axis;
      ctx.strokeRect(bx + 0.5, 2.5, width - 1, 15);
      ctx.fillStyle = CHART.inkSoft;
      ctx.fillText(text, bx + 5, 13.5);
    }
  }, [data, filter, playingId, selectedId, size]);

  useEffect(() => {
    draw();
  }, [draw]);

  // Ease the drawn window towards a window someone else chose — an agent tool
  // asking for 02:00–04:00, or a jump from a chart click.
  useEffect(() => {
    const from = viewRef.current;
    const to = view;
    const unchanged = from.t0 === to.t0 && from.t1 === to.t1;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (unchanged || reduce || performance.now() < settleUntil.current) {
      viewRef.current = to;
      draw();
      return;
    }

    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    const started = performance.now();
    const zoom = Math.abs(
      Math.log(
        Math.max(1e-6, to.t1 - to.t0) / Math.max(1e-6, from.t1 - from.t0),
      ),
    );
    const duration = Math.min(560, 260 + zoom * 120);

    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      viewRef.current = {
        t0: from.t0 + (to.t0 - from.t0) * eased,
        t1: from.t1 + (to.t1 - from.t1) * eased,
      };
      draw();
      frameRef.current = progress < 1 ? requestAnimationFrame(step) : null;
    };
    frameRef.current = requestAnimationFrame(step);

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [draw, view]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (event: WheelEvent) => {
      if (!data) return;
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const at = view.t0 + ((event.clientX - rect.left) / rect.width) * (view.t1 - view.t0);
      const factor = event.deltaY > 0 ? 1.3 : 1 / 1.3;
      settleUntil.current = performance.now() + 320;
      const span = Math.min(
        Math.max(data.duration_s, 1),
        Math.max(1.5, (view.t1 - view.t0) * factor),
      );
      let t0 = at - (at - view.t0) * (span / (view.t1 - view.t0));
      t0 = Math.max(0, Math.min(t0, Math.max(0, data.duration_s - span)));
      onViewChange(t0, t0 + span);
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [data, onViewChange, view]);

  return (
    <div className="strip-box" ref={wrapRef}>
      <canvas
        id="timeline"
        ref={canvasRef}
        style={{ width: "100%", height: "100%" }}
        onPointerDown={(event) => {
          if (!data) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const x = event.clientX - rect.left;
          const y = event.clientY - rect.top;
          const hit = hitboxes.current.find(
            (box) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1,
          );
          dragging.current = { x: event.clientX, t0: view.t0, moved: false, width: rect.width };
          event.currentTarget.setPointerCapture(event.pointerId);
          if (hit) onSelect(hit.event);
        }}
        onPointerMove={(event) => {
          if (!data) return;
          const rect = event.currentTarget.getBoundingClientRect();
          hoverX.current = event.clientX - rect.left;
          const drag = dragging.current;
          if (!drag) {
            draw();
            return;
          }
          const dx = event.clientX - drag.x;
          if (Math.abs(dx) > 3) drag.moved = true;
          if (!drag.moved) {
            draw();
            return;
          }
          settleUntil.current = performance.now() + 320;
          const span = view.t1 - view.t0;
          const shift = (-dx / drag.width) * span;
          const t0 = Math.max(0, Math.min(drag.t0 + shift, Math.max(0, data.duration_s - span)));
          onViewChange(t0, t0 + span);
        }}
        onPointerLeave={() => {
          hoverX.current = null;
          draw();
        }}
        onPointerUp={() => {
          dragging.current = null;
        }}
      />
    </div>
  );
}
