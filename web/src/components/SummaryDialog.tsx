import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";

import { COLORS, LANES, NICE } from "../constants";
import { AnimatedNumber, EASE_OUT } from "./AnimatedNumber";
import { clock, countByLabel, fmt, labelOf, longDay } from "../format";
import { loudestEvents, reviewedIds } from "../state/selectors";
import type { CaseData, PatientDetail, SummaryScope } from "../types";

export function SummaryDialog({ open, scope, detail, caseData, onClose, onOpenEvent }: {
  open: boolean;
  scope: SummaryScope;
  detail: PatientDetail | null;
  caseData: CaseData | null;
  onClose: () => void;
  onOpenEvent: (eventId: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose, open]);

  const counts = countByLabel(caseData?.events ?? []);
  const reviewed = reviewedIds(caseData).size;
  const loudest = loudestEvents(caseData, 3);
  const nights = detail?.nights ?? [];
  const totalSounds = nights.reduce((sum, night) => sum + night.total, 0);
  const trend = nights.length ? `${nights[0].coughs} → ${nights[nights.length - 1].coughs}` : "—";
  const title = caseData?.recorded_on
    ? `Night of ${longDay(caseData.recorded_on)}`
    : caseData?.filename ?? "No night open";

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="summary-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: EASE_OUT }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
      <motion.div
        className="summary-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="summary-title"
        id="screening-summary"
        initial={{ opacity: 0, y: 16, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.99 }}
        transition={{ type: "spring", stiffness: 420, damping: 36, mass: 0.9 }}
      >
        <div className="summary-head">
          <div>
            <div className="eyebrow">Screening summary · {scope === "patient" ? "record to date" : "this night"}</div>
            <h2 id="summary-title">{detail ? detail.patient.label : caseData?.filename ?? "Recording"}</h2>
            <div className="summary-meta">
              {detail
                ? `${detail.patient.age ?? "?"}${detail.patient.sex ? ` ${detail.patient.sex}` : ""} · ${detail.patient.phc || "no site"}`
                : "uploaded recording"}
              {" · "}
              {title}
            </div>
          </div>
          <button ref={closeRef} className="quiet" onClick={onClose} aria-label="Close summary">
            Close
          </button>
        </div>

        <div className="summary-stats">
          <div><span className="n"><AnimatedNumber value={caseData?.events.length ?? 0} /></span><span className="k">Sounds tonight</span></div>
          <div><span className="n"><AnimatedNumber value={counts.Cough ?? 0} /></span><span className="k">Coughs tonight</span></div>
          <div><span className="n"><AnimatedNumber value={reviewed} /></span><span className="k">Reviewed</span></div>
          <div><span className="n"><AnimatedNumber value={nights.length} /></span><span className="k">Nights on file</span></div>
        </div>

        <div className="summary-grid">
          <section>
            <h3>What was heard tonight</h3>
            <table className="evidence">
              <tbody>
                {LANES.filter((lane) => counts[lane]).map((lane) => (
                  <tr key={lane}>
                    <td>
                      <span className="summary-swatch" style={{ background: COLORS[lane] }} />
                      {NICE[lane]}
                    </td>
                    <td>{counts[lane]}</td>
                  </tr>
                ))}
                {!caseData?.events.length ? (
                  <tr><td>No sounds above threshold</td><td>0</td></tr>
                ) : null}
              </tbody>
            </table>
          </section>

          <section>
            <h3>Across recorded nights</h3>
            <table className="evidence">
              <tbody>
                <tr><td>Nights recorded</td><td>{nights.length}</td></tr>
                <tr><td>Sounds in total</td><td>{totalSounds.toLocaleString()}</td></tr>
                <tr><td>Coughs first → last</td><td>{trend}</td></tr>
                <tr><td>This recording</td><td>{caseData ? fmt(caseData.duration_s) : "—"}</td></tr>
              </tbody>
            </table>
          </section>
        </div>

        <section>
          <h3>Loudest sounds</h3>
          <div className="summary-loudest">
            {loudest.map((event) => (
              <button
                key={event.id}
                className="summary-sound"
                onClick={() => {
                  onOpenEvent(event.id);
                  onClose();
                }}
              >
                <span className="dot" style={{ background: COLORS[event.label] || COLORS.other }} />
                <span className="t">{clock(event.start_s)}</span>
                <span className="lbl">{labelOf(event)}</span>
                <span className="sc">{event.peak.toFixed(2)}</span>
              </button>
            ))}
            {!loudest.length ? <p className="placeholder">Nothing was found above threshold.</p> : null}
          </div>
        </section>

        <p className="summary-caveat">
          Counts are model scores over recorded sound, not a diagnosis. Clips and the reason each
          sound was flagged are in the evidence panel.
        </p>
      </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
