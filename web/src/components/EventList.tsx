import { useEffect, useRef } from "react";

import { COLORS, LANES, NICE, PAGE } from "../constants";
import { clock, labelOf } from "../format";
import type { AudioEvent, CaseData, Lane } from "../types";

export function EventList({ caseData, filter, shown, selectedId, highlightIds, onSelect, onFilter, onShowMore }: {
  caseData: CaseData;
  filter: Lane | null;
  shown: number;
  selectedId: string | null;
  highlightIds: string[];
  onSelect: (event: AudioEvent) => void;
  onFilter: (label: Lane | null) => void;
  onShowMore: () => void;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const counts: Record<string, number> = {};
  caseData.events.forEach((event) => {
    counts[event.label] = (counts[event.label] || 0) + 1;
  });
  const used = LANES.filter((lane) => counts[lane]);
  const rows = caseData.events.filter((event) => !filter || event.label === filter);
  const page = rows.slice(0, shown);
  const verdicts = new Map(caseData.reviews.map((review) => [review.event_id, review.verdict]));
  // Re-key the rows the agent just pointed at, so its highlight re-enters and
  // flashes instead of quietly being true already.
  const highlightKey = highlightIds.join("|");

  useEffect(() => {
    if (!selectedId) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-id="${selectedId}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  return (
    <div id="findings">
      <div className="list-head">
        <h2>Sounds found</h2>
        <span className="count">
          {!rows.length
            ? ""
            : rows.length > shown
              ? `showing ${shown} of ${rows.length} · earliest first`
              : `${rows.length} ${filter ? NICE[filter].toLowerCase() : "in total"}`}
        </span>
      </div>

      <div className="filters" id="legend">
        <button
          className="chip"
          aria-pressed={filter === null}
          onClick={() => onFilter(null)}
        >
          All <span className="c">{caseData.events.length}</span>
        </button>
        {used.map((lane) => (
          <button
            key={lane}
            className="chip"
            aria-pressed={filter === lane}
            onClick={() => onFilter(lane)}
          >
            <i style={{ background: COLORS[lane] }} />
            {NICE[lane]} <span className="c">{counts[lane]}</span>
          </button>
        ))}
      </div>

      <div id="events" ref={listRef} style={{ marginTop: 12 }}>
        {!rows.length ? <div className="empty-list">Nothing in this category.</div> : null}
        {page.map((event, index) => {
          const verdict = verdicts.get(event.id);
          const highlighted = highlightIds.includes(event.id);
          return (
            <button
              key={highlighted ? `${event.id}@${highlightKey}` : event.id}
              className={`row${highlighted ? " hit" : ""}`}
              data-id={event.id}
              aria-current={selectedId === event.id}
              style={{ animationDelay: `${Math.min(index, 12) * 8}ms` }}
              onClick={() => onSelect(event)}
            >
              <span className="dot" style={{ background: COLORS[event.label] || COLORS.other }} />
              <span className="t">{clock(event.start_s)}</span>
              <span className="lbl">
                {labelOf(event)}
                {event.label === "other" && event.detail
                  ? ""
                  : ` · ${Math.max(1, Math.round(event.end_s - event.start_s))}s`}
              </span>
              <span className="bar">
                <i
                  style={{
                    width: `${Math.round(Math.min(1, event.peak) * 100)}%`,
                    background: COLORS[event.label] || COLORS.other,
                  }}
                />
              </span>
              {verdict ? (
                <span
                  className="flag"
                  style={{ color: verdict === "agree" ? "var(--accent)" : "var(--f-alert)" }}
                >
                  {verdict === "agree" ? "✓" : "✗"}
                </span>
              ) : (
                <span className="sc">{event.peak.toFixed(2)}</span>
              )}
            </button>
          );
        })}
        {rows.length > shown ? (
          <button className="more" onClick={onShowMore}>
            Show {Math.min(PAGE, rows.length - shown)} more · {rows.length - shown} left
          </button>
        ) : null}
      </div>
    </div>
  );
}
