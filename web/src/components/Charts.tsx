import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { CHART, COLORS, LANES, NICE } from "../constants";
import { fmt, isoDay, longDay, mrn, parseDay, shortDay } from "../format";
import type { NightSummary, PatientDetail, PatientSummary } from "../types";
import { AnimatedNumber } from "./AnimatedNumber";

export function useElementWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, width];
}

export function Sparkline({ values, width = 40, height = 14 }: {
  values: number[];
  width?: number;
  height?: number;
}) {
  if (!values.length) return <svg width={width} height={height} aria-hidden="true" />;
  const max = Math.max(...values, 1);
  const points = values.map((value, index) => {
    const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * (width - 2) + 1;
    const y = height - 2 - (value / max) * (height - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg width={width} height={height} aria-hidden="true">
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke={COLORS.Cough}
        strokeWidth="1.3"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PatientRoster({ patients, currentId, onPick }: {
  patients: PatientSummary[];
  currentId: string | null;
  onPick: (id: string) => void;
}) {
  const nights = patients.reduce((total, patient) => total + (patient.nights || 0), 0);
  if (!patients.length) return null;

  return (
    <section className="roster-card" id="patient-roster">
      <div className="sec-head">
        <span className="title">Patients on file</span>
        <span className="meta">{patients.length} records · {nights} nights recorded</span>
      </div>
      <div className="roster">
        {patients.map((patient) => (
          <motion.button
            key={patient.id}
            className="p-card"
            aria-pressed={patient.id === currentId}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.99 }}
            transition={{ type: "spring", stiffness: 480, damping: 34 }}
            onClick={() => {
              if (patient.id !== currentId) onPick(patient.id);
            }}
            title={`${patient.label} · ${mrn(patient.id)} · ${patient.nights} recorded nights · ${patient.coughs} coughs · ${patient.sounds} sounds`}
          >
            <span className="id">{patient.label}</span>
            <span className="who">
              {mrn(patient.id)} · {patient.age ?? "?"}{patient.sex ? ` ${patient.sex}` : ""} ·{" "}
              {patient.phc || "no site"}
            </span>
            <span className="foot">
              <span className="n">{patient.nights} nights</span>
              <Sparkline values={patient.spark} />
            </span>
          </motion.button>
        ))}
      </div>
    </section>
  );
}

export function PatientCard({ detail, onSummary }: { detail: PatientDetail; onSummary: () => void }) {
  const patient = detail.patient;
  const nights = detail.nights;
  const total = nights.reduce((sum, night) => sum + night.total, 0);
  const note = [
    patient.referred ? `Referred for ${patient.referred.toLowerCase()}.` : "",
    patient.note ?? "",
  ].filter(Boolean).join(" ");

  return (
    <section className="patient-card" id="patient-card">
      <div className="p-row">
        <div className="p-who">
          <div className="eyebrow">
            Patient · <span className="p-mrn mono">{mrn(patient.id)}</span>
          </div>
          <h1>{patient.label}</h1>
          <div className="p-meta">
            {patient.age ?? "?"}{patient.sex ? ` ${patient.sex}` : ""} ·{" "}
            <b>{patient.phc || "no site"}</b>
            {patient.village ? ` · ${patient.village}` : ""}
          </div>
        </div>
        <div className="p-stats">
          <div className="p-stat"><span className="n"><AnimatedNumber value={nights.length} /></span><span className="k">Nights</span></div>
          <div className="p-stat"><span className="n"><AnimatedNumber value={total} /></span><span className="k">Sounds</span></div>
          <div className="p-stat">
            <span className="n">
              {nights.length ? `${nights[0].coughs} → ${nights[nights.length - 1].coughs}` : "—"}
            </span>
            <span className="k">Cough trend</span>
          </div>
        </div>
      </div>
      {note ? <div className="p-note">{note}</div> : null}
      {patient.history ? <div className="p-history">{patient.history}</div> : null}
      <button className="p-summary" onClick={onSummary}>
        Patient summary
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 12h13M13 6.5l5.5 5.5L13 17.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </section>
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const monthKeyOf = (day: Date): number => day.getFullYear() * 12 + day.getMonth();

const toneOf = (night: NightSummary, min: number, max: number): string => {
  // Quartiles of this patient's own range, so a steady month and a rising one
  // both show four distinguishable shades instead of one flat block.
  const share = (night.coughs - min) / Math.max(1, max - min);
  return share > 0.75 ? "is-l4" : share > 0.5 ? "is-l3" : share > 0.25 ? "is-l2" : "is-l1";
};

export function CalendarHeatmap({ detail, currentCaseId, focused, onOpenNight, onPrefetch }: {
  detail: PatientDetail;
  currentCaseId: string | null;
  focused: boolean;
  onOpenNight: (caseId: string) => void;
  onPrefetch: (caseId: string) => void;
}) {
  const nights = detail.nights;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const todayIso = isoDay(today);
  const byDay = new Map(nights.map((night) => [night.recorded_on, night]));
  const latest = nights.length ? nights[nights.length - 1] : null;
  const earliest = nights.length ? nights[0] : null;
  const [cursor, setCursor] = useState(() => {
    const base = latest ? parseDay(latest.recorded_on) : today;
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const [hover, setHover] = useState<string | null>(null);
  const key = monthKeyOf(cursor);
  const earliestKey = monthKeyOf(earliest ? parseDay(earliest.recorded_on) : today);
  const canPrev = key > earliestKey;
  const canNext = key < monthKeyOf(today);
  const monthLabel = cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const sameMonth = (night: NightSummary) =>
    monthKeyOf(parseDay(night.recorded_on)) === key;
  const monthNights = nights.filter(sameMonth);
  const currentNight = nights.find((night) => night.case_id === currentCaseId) ?? null;
  let preview: NightSummary | null = hover ? byDay.get(hover) ?? null : null;
  if (!preview && currentNight && sameMonth(currentNight)) preview = currentNight;
  if (!preview && monthNights.length) preview = monthNights[monthNights.length - 1];

  const counts = nights.map((night) => night.coughs);
  const max = Math.max(1, ...counts);
  const min = nights.length ? Math.min(...counts) : 0;

  const leading = (cursor.getDay() + 6) % 7;
  const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((leading + daysInMonth) / 7);

  return (
    <section className={`panel cal-panel${focused ? " is-focused" : ""}`} id="calendar-panel">
      <div className="head cal-head">
        <div className="cal-title">
          <span className="title">Recordings</span>
          <span className="sub">
            {nights.length} nights on file{monthNights.length ? ` · ${monthNights.length} this month` : ""}
          </span>
        </div>
        <div className="cal-nav">
          <button
            className="cal-step"
            aria-label="Previous month"
            disabled={!canPrev}
            onClick={() => {
              setHover(null);
              setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1));
            }}
          >
            ‹
          </button>
          <span className="cal-month">{monthLabel}</span>
          <button
            className="cal-step"
            aria-label="Next month"
            disabled={!canNext}
            onClick={() => {
              setHover(null);
              setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1));
            }}
          >
            ›
          </button>
          <button
            className="cal-today"
            disabled={key === monthKeyOf(today)}
            onClick={() => {
              setHover(null);
              setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
            }}
          >
            Today
          </button>
        </div>
      </div>

      <div className="cal-dow" aria-hidden="true">
        {WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="cal-grid" role="grid" aria-label={`Recordings in ${monthLabel}`}>
        {Array.from({ length: weeks * 7 }, (_, index) => {
          const dayNumber = index - leading + 1;
          if (dayNumber < 1 || dayNumber > daysInMonth) {
            return <div key={`blank-${index}`} className="cal-cell is-blank" aria-hidden="true" />;
          }
          const date = new Date(cursor.getFullYear(), cursor.getMonth(), dayNumber, 12);
          const iso = isoDay(date);
          const night = byDay.get(iso) ?? null;
          const future = iso > todayIso;
          const classes = ["cal-cell"];
          if (!night) classes.push("is-empty");
          if (future) classes.push("is-future");
          if (iso === todayIso) classes.push("is-today");
          if (night?.case_id === currentCaseId) classes.push("is-current");
          if (night) classes.push(toneOf(night, min, max));

          if (!night) {
            return (
              <div
                key={iso}
                className={classes.join(" ")}
                role="gridcell"
                aria-label={`${longDay(iso)}, no recording`}
                style={{ animationDelay: `${Math.min(index, 24) * 5}ms` }}
              >
                <span className="cal-d">{dayNumber}</span>
              </div>
            );
          }

          return (
            <button
              key={iso}
              type="button"
              role="gridcell"
              className={classes.join(" ")}
              data-case={night.case_id}
              style={{ animationDelay: `${Math.min(index, 24) * 5}ms` }}
              aria-label={`${longDay(iso)}: ${night.coughs} coughs, ${night.total} sounds`}
              title={`Night of ${longDay(iso)} — ${night.total} sounds, ${night.coughs} coughs`}
              onMouseEnter={() => {
                setHover(iso);
                onPrefetch(night.case_id);
              }}
              onMouseLeave={() => setHover(null)}
              onFocus={() => {
                setHover(iso);
                onPrefetch(night.case_id);
              }}
              onBlur={() => setHover(null)}
              onPointerDown={() => onPrefetch(night.case_id)}
              onClick={() => onOpenNight(night.case_id)}
            >
              <span className="cal-d">{dayNumber}</span>
            </button>
          );
        })}
      </div>

      <div className="cal-legend">
        <span className="cal-scale" aria-hidden="true">
          <i className="is-l1" /><i className="is-l2" /><i className="is-l3" /><i className="is-l4" />
        </span>
        <span>fewer → more coughs</span>
        <span className="cal-hint">Click a day to open that night</span>
      </div>

      {preview ? (
        <div className="cal-preview">
          <div>
            <b>Night of {longDay(preview.recorded_on)}</b>
            <span>
              {fmt(preview.duration_s)} · {preview.total} sounds · {preview.coughs} coughs
            </span>
          </div>
          <button className="solid" onClick={() => onOpenNight(preview.case_id)}>
            {preview.case_id === currentCaseId ? "Open timeline" : "Open night"}
          </button>
        </div>
      ) : (
        <p className="cal-none">No recordings in {monthLabel}.</p>
      )}
    </section>
  );
}

export function RecordingLog({ detail, currentCaseId, onOpenNight }: {
  detail: PatientDetail;
  currentCaseId: string | null;
  onOpenNight: (caseId: string) => void;
}) {
  const nights = [...detail.nights].reverse();
  const recorded = nights.reduce((sum, night) => sum + (night.duration_s || 0), 0);
  const sounds = nights.reduce((sum, night) => sum + night.total, 0);

  return (
    <section className="panel log-panel" id="recording-log">
      <div className="head">
        <span className="title">Recording log</span>
        <span className="sub">
          {nights.length} files · {fmt(recorded)} recorded · {sounds} sounds
        </span>
      </div>
      <div className="log">
        <div className="log-row log-head">
          <span>Date</span>
          <span>File</span>
          <span className="num">Length</span>
          <span className="num">Sounds</span>
          <span className="num">Coughs</span>
          <span />
        </div>
        {nights.map((night, index) => (
          <div
            key={night.case_id}
            className={`log-row${night.case_id === currentCaseId ? " is-current" : ""}`}
            style={{ animationDelay: `${Math.min(index, 8) * 18}ms` }}
          >
            <span className="log-date">{longDay(night.recorded_on)}</span>
            <span className="log-file mono" title={night.filename}>{night.filename}</span>
            <span className="num log-length">{fmt(night.duration_s)}</span>
            <span className="num">{night.total}</span>
            <span className="num">{night.coughs}</span>
            <button
              className="quiet"
              onClick={() => onOpenNight(night.case_id)}
              aria-label={`Open the recording from ${longDay(night.recorded_on)}`}
            >
              {night.case_id === currentCaseId ? "Open" : "Open night"}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function TrendChart({ detail, currentCaseId, focused, highlight, onOpenNight }: {
  detail: PatientDetail;
  currentCaseId: string | null;
  focused: boolean;
  highlight: "cough" | "snoring" | null;
  onOpenNight: (caseId: string) => void;
}) {
  const [ref, measured] = useElementWidth<HTMLDivElement>();
  const nights = detail.nights;
  const width = Math.max(240, measured || 360);
  const height = 136;
  const margin = { l: 26, r: 10, t: 8, b: 21 };
  const innerW = width - margin.l - margin.r;
  const innerH = height - margin.t - margin.b;
  const peak = Math.max(10, ...nights.map((night) => Math.max(night.coughs, night.counts.Snoring || 0)));
  const top = Math.ceil(peak / 10) * 10;
  const x = (index: number) =>
    margin.l + (nights.length === 1 ? innerW / 2 : (index / (nights.length - 1)) * innerW);
  const y = (value: number) => margin.t + innerH - (value / top) * innerH;
  const snore = nights.map((night) => night.counts.Snoring || 0);
  const first = nights[0]?.coughs ?? 0;
  const last = nights[nights.length - 1]?.coughs ?? 0;
  const arrow = last < first ? "▼" : last > first ? "▲" : "■";
  const coughOpacity = highlight === "snoring" ? 0.3 : 1;
  const snoreOpacity = highlight === "cough" ? 0.3 : 1;

  return (
    <section className={`panel${focused ? " is-focused" : ""}`} id="trend-panel">
      <div className="head">
        <span className="title">Coughs per night</span>
        <span className="legend">
          <span><i style={{ background: "var(--c-cough)" }} />coughs</span>
          <span><i style={{ background: "var(--c-snore)" }} />snoring</span>
        </span>
        <span className="sub">{first} → {last} coughs {arrow}</span>
      </div>
      <div id="trend" ref={ref}>
        {nights.length ? (
          <svg
            className="chart"
            viewBox={`0 0 ${width} ${height}`}
            width={width}
            height={height}
            role="img"
            aria-label="Coughs and snoring per recorded night"
          >
            {[0, top / 2, top].map((value) => (
              <g key={value}>
                <line
                  x1={margin.l}
                  x2={width - margin.r}
                  y1={y(value)}
                  y2={y(value)}
                  stroke={value === 0 ? CHART.axis : CHART.grid}
                  strokeWidth={1}
                />
                <text x={margin.l - 6} y={y(value) + 3.2} textAnchor="end" fontSize={9} fill={CHART.label}>
                  {value}
                </text>
              </g>
            ))}

            {nights.length > 1 ? (
              <path
                className="chart-area"
                d={`M ${x(0)} ${y(0)} L ${nights.map((night, index) => `${x(index)} ${y(night.coughs)}`).join(" L ")} L ${x(nights.length - 1)} ${y(0)} Z`}
                fill="rgba(180,68,31,.08)"
                opacity={coughOpacity}
              />
            ) : null}

            {nights.length > 1 ? (
              <polyline
                className="chart-line"
                pathLength={1}
                points={nights.map((night, index) => `${x(index)},${y(night.coughs)}`).join(" ")}
                fill="none"
                stroke={COLORS.Cough}
                strokeWidth={highlight === "cough" ? 2.6 : 1.8}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={coughOpacity}
              />
            ) : null}

            {nights.length > 1 ? (
              <polyline
                className="chart-line is-snore"
                pathLength={1}
                points={snore.map((value, index) => `${x(index)},${y(value)}`).join(" ")}
                fill="none"
                stroke={COLORS.Snoring}
                strokeWidth={highlight === "snoring" ? 2.6 : 1.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={snoreOpacity}
              />
            ) : null}

            {nights.map((night, index) => (
              <circle
                key={night.case_id}
                className="dot"
                cx={x(index)}
                cy={y(night.coughs)}
                r={night.case_id === currentCaseId ? 4.4 : 3.2}
                fill={COLORS.Cough}
                stroke={night.case_id === currentCaseId ? CHART.accent : CHART.surface}
                strokeWidth={night.case_id === currentCaseId ? 1.4 : 1}
                style={{ animationDelay: `${Math.min(index, 14) * 20}ms` }}
                role="button"
                tabIndex={0}
                onClick={() => onOpenNight(night.case_id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onOpenNight(night.case_id);
                  }
                }}
              >
                <title>{`${shortDay(night.recorded_on)} — ${night.coughs} coughs, ${night.total} sounds`}</title>
              </circle>
            ))}

            {[...new Set([0, Math.floor((nights.length - 1) / 2), nights.length - 1])].map((index) => (
              <text
                key={index}
                x={x(index)}
                y={height - 6}
                textAnchor="middle"
                fontSize={9.5}
                fill={CHART.label}
              >
                {shortDay(nights[index].recorded_on)}
              </text>
            ))}
          </svg>
        ) : null}
      </div>
    </section>
  );
}

export function HourChart({ detail, focused }: { detail: PatientDetail; focused: boolean }) {
  const [ref, measured] = useElementWidth<HTMLDivElement>();
  const hours = detail.hours ?? [];
  const width = Math.max(300, measured || 600);
  const height = 98;
  const margin = { l: 26, r: 10, t: 8, b: 20 };
  const innerW = width - margin.l - margin.r;
  const innerH = height - margin.t - margin.b;
  const totals = hours.map((bucket) => LANES.reduce((sum, lane) => sum + (bucket[lane] || 0), 0));
  const top = Math.max(10, Math.ceil(Math.max(...totals, 1) / 10) * 10);
  const slot = innerW / Math.max(1, hours.length);
  const barWidth = Math.min(70, slot * 0.62);
  const busiest = totals.indexOf(Math.max(...totals));

  return (
    <section className={`panel${focused ? " is-focused" : ""}`} id="hours-panel">
      <div className="head">
        <span className="title">When sounds happen</span>
        <span className="sub">
          {detail.nights.length} nights
          {Math.max(...totals, 0) ? ` · busiest ${busiest}–${busiest + 1} h (${totals[busiest]})` : ""}
        </span>
      </div>
      <div id="hours" ref={ref}>
        <svg
          className="chart"
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          role="img"
          aria-label="Sounds by hour after the recording started, stacked by label"
        >
          {[0, top].map((value) => (
            <g key={value}>
              <line
                x1={margin.l}
                x2={width - margin.r}
                y1={margin.t + innerH - (value / top) * innerH}
                y2={margin.t + innerH - (value / top) * innerH}
                stroke={value === 0 ? CHART.axis : CHART.grid}
                strokeWidth={1}
              />
              <text
                x={margin.l - 6}
                y={margin.t + innerH - (value / top) * innerH + 3.2}
                textAnchor="end"
                fontSize={9}
                fill={CHART.label}
              >
                {value}
              </text>
            </g>
          ))}

          {hours.map((bucket, index) => {
            const centre = margin.l + slot * index + slot / 2;
            const left = centre - barWidth / 2;
            let accumulated = 0;
            const parts = LANES.filter((lane) => bucket[lane]).map(
              (lane) => `${NICE[lane]} ${bucket[lane]}`,
            );
            return (
              <g key={index}>
                <title>
                  {`${index}–${index + 1} h after start — ${totals[index]} sounds`}
                  {parts.length ? ` (${parts.join(", ")})` : ""}
                </title>
                {LANES.map((lane) => {
                  const count = bucket[lane] || 0;
                  if (!count) return null;
                  const barHeight = (count / top) * innerH;
                  const topY = margin.t + innerH - accumulated - barHeight;
                  accumulated += barHeight;
                  return (
                    <rect
                      key={lane}
                      className="bar"
                      x={left}
                      y={topY}
                      width={barWidth}
                      height={barHeight}
                      fill={COLORS[lane]}
                      stroke={CHART.surface}
                      strokeWidth={1}
                      style={{ animationDelay: `${Math.min(index, 12) * 12}ms` }}
                    />
                  );
                })}
                <text
                  x={centre}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill={CHART.label}
                >
                  {index < 8 ? index : "8+"}
                </text>
              </g>
            );
          })}

          <text x={width - margin.r} y={margin.t + 8} textAnchor="end" fontSize={9} fill={CHART.label}>
            hour of the night
          </text>
        </svg>
      </div>
    </section>
  );
}
