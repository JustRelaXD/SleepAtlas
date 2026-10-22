import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

import { clock, labelOf } from "../format";
import { EASE_OUT } from "./AnimatedNumber";
import type { AudioEvent, CaseData, WhyAnswer } from "../types";

export function EvidencePanel({ caseData, event, why, whyLoading, onLoadWhy, onReview }: {
  caseData: CaseData | null;
  event: AudioEvent | null;
  why: WhyAnswer | null;
  whyLoading: boolean;
  onLoadWhy: (eventId: string) => void;
  onReview: (verdict: "agree" | "disagree", note: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setNote("");
    setSubmitted(false);
  }, [event?.id]);

  if (!caseData || !event) {
    return (
      <div id="detail" className="placeholder">
        {caseData
          ? caseData.events.length
            ? "Pick a marked stretch on the night strip, or a row in the list. You will see the score that triggered it and a short clip to listen to."
            : "Nothing to inspect for this recording."
          : "Pick a marked stretch on the night strip, or a row in the list. You will see the score that triggered it and a short clip to listen to."}
      </div>
    );
  }

  const badge = [...caseData.reviews].reverse().find((review) => review.event_id === event.id);
  const duration = Math.max(0.1, event.end_s - event.start_s);
  const source = event.clip
    ? `/clips/${encodeURIComponent(event.clip)}`
    : `/audio/${caseData.id}#t=${event.start_s},${event.end_s}`;

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={event.id}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: EASE_OUT }}
      >
      <div id="detail">
        <div className="sel-head">
          <div style={{ flex: 1 }}>
            <h2>{labelOf(event)}</h2>
            <div className="sel-meta">
              {clock(event.start_s)} · {duration.toFixed(1)}s · peak {event.peak.toFixed(2)}
            </div>
          </div>
          {badge ? (
            <span
              className="flag"
              style={{ color: badge.verdict === "agree" ? "var(--accent)" : "var(--f-alert)" }}
            >
              {badge.verdict}
            </span>
          ) : null}
        </div>
        <audio controls preload="none" style={{ marginTop: 10 }} src={source} />
        <div className="sel-meta mono" style={{ marginTop: 6, fontSize: 11 }}>
          {event.id} · threshold {event.threshold.toFixed(2)}
        </div>
        <button
          className="solid why-btn"
          style={{ marginTop: 12 }}
          disabled={whyLoading}
          onClick={() => onLoadWhy(event.id)}
        >
          {whyLoading ? "Building the answer…" : "Why was this flagged?"}
        </button>
      </div>

      {why ? (
        <div className="answer">
          <div className="divider" />
          <p className="lead">{why.headline}</p>

          <div>
            <h3>The record</h3>
            <table className="evidence">
              <tbody>
                <tr><td>Event</td><td>{why.evidence.event_id}</td></tr>
                <tr><td>Window</td><td>{clock(why.evidence.start_s)} → {clock(why.evidence.end_s)}</td></tr>
                <tr><td>Peak / mean score</td><td>{why.evidence.peak_score.toFixed(2)} / {why.evidence.mean_score.toFixed(2)}</td></tr>
                <tr><td>Threshold</td><td>{why.evidence.threshold.toFixed(2)}</td></tr>
                <tr><td>Frames above</td><td>{why.evidence.frames_above_threshold}</td></tr>
              </tbody>
            </table>
          </div>

          <div>
            <h3>What the sound is</h3>
            <p>{why.observed}</p>
          </div>

          <div>
            <h3>Possible explanations</h3>
            <div className="poss">
              {why.possible.map((item, index) => (
                <div
                  className="item"
                  key={item.name}
                  style={{ animationDelay: `${80 + Math.min(index, 6) * 40}ms` }}
                >
                  <div className="top"><b>{item.name}</b><span className="tag">{item.status}</span></div>
                  <p>{item.note}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3>What this does not tell you</h3>
            <ul className="plain">
              {why.limits.map((limit) => <li key={limit}>{limit}</li>)}
            </ul>
          </div>

          <div>
            <h3>Next</h3>
            <ul className="plain">
              {why.next_steps.map((step) => <li key={step}>{step}</li>)}
            </ul>
          </div>

          <div>
            <h3>Do you agree with the label?</h3>
            <div className="review">
              <input
                value={note}
                onChange={(input) => setNote(input.target.value)}
                placeholder="what did you hear instead? (optional)"
                maxLength={200}
                disabled={submitted}
              />
              <button
                disabled={submitted}
                onClick={() => {
                  setSubmitted(true);
                  void onReview("agree", note);
                }}
              >
                Agree
              </button>
              <button
                disabled={submitted}
                onClick={() => {
                  setSubmitted(true);
                  void onReview("disagree", note);
                }}
              >
                Disagree
              </button>
            </div>
            {submitted ? <div className="logged" style={{ marginTop: 6 }}>Logged.</div> : null}
          </div>
        </div>
      ) : null}
      </motion.div>
    </AnimatePresence>
  );
}
