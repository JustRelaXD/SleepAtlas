import { useEffect, useRef, useState } from "react";

import { COLORS } from "../constants";
import { clock, labelOf } from "../format";
import { keyEvents } from "../state/selectors";
import type { AudioEvent, CaseData } from "../types";

const PlayIcon = () => (
  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M3 1.8l7 4.2-7 4.2V1.8z" fill="currentColor" />
  </svg>
);

const PauseIcon = () => (
  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <rect x="3" y="2" width="2.2" height="8" rx="0.6" fill="currentColor" />
    <rect x="6.8" y="2" width="2.2" height="8" rx="0.6" fill="currentColor" />
  </svg>
);

const DownloadIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3.5v11M7.5 10.5L12 15l4.5-4.5M4.5 19.5h15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * The shortcut past the night strip: the strongest sounds in this recording,
 * already cut into clips, each one playable and downloadable in place. The
 * strip is still there for context; this is the list you reach for when you
 * only want to hear the main events.
 */
export function KeySounds({ caseData, onInspect, onAll, onPlayingChange }: {
  caseData: CaseData;
  onInspect: (event: AudioEvent) => void;
  onAll: () => void;
  onPlayingChange: (eventId: string | null) => void;
}) {
  const events = keyEvents(caseData, 6);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;
  const [playing, setPlaying] = useState<string | null>(null);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
      onPlayingChangeRef.current(null);
    };
  }, []);

  if (!events.length) return null;

  const toggle = (event: AudioEvent) => {
    const audio = audioRef.current;
    if (!audio || !event.clip) {
      onInspect(event);
      return;
    }
    if (playing === event.id) {
      audio.pause();
      setPlaying(null);
      onPlayingChange(null);
      return;
    }
    audio.src = `/clips/${encodeURIComponent(event.clip)}`;
    void audio
      .play()
      .then(() => {
        setPlaying(event.id);
        onPlayingChange(event.id);
      })
      .catch(() => {
        setPlaying(null);
        onPlayingChange(null);
        onInspect(event);
      });
  };

  return (
    <section className="key-sounds" id="key-sounds">
      <div className="key-head">
        <div className="key-title">
          <span className="title">Key sounds</span>
          <span className="sub">Strongest first · play a clip or open its evidence</span>
        </div>
        <button className="quiet" onClick={onAll}>
          All sounds
        </button>
      </div>

      <div className="key-rows">
        {events.map((event) => {
          const isPlaying = playing === event.id;
          const duration = Math.max(0.1, event.end_s - event.start_s);
          return (
            <div className={`key-row${isPlaying ? " is-playing" : ""}`} key={event.id}>
              <button
                className="key-play"
                aria-label={`${isPlaying ? "Pause" : "Play"} ${labelOf(event)} at ${clock(event.start_s)}`}
                title={event.clip ? "Play this clip" : "Open the evidence and play from the recording"}
                onClick={() => toggle(event)}
              >
                {isPlaying ? <PauseIcon /> : <PlayIcon />}
              </button>

              <button className="key-open" onClick={() => onInspect(event)}>
                <span
                  className="dot"
                  style={{ background: COLORS[event.label] || COLORS.other }}
                />
                <span className="key-label">{labelOf(event)}</span>
                <span className="key-meta">
                  {clock(event.start_s)} · {duration.toFixed(1)}s
                </span>
              </button>

              <span className="key-peak" title="Peak score">
                {event.peak.toFixed(2)}
              </span>

              {event.clip ? (
                <a
                  className="key-dl"
                  href={`/clips/${encodeURIComponent(event.clip)}`}
                  download={event.clip}
                  title="Download this clip"
                  aria-label={`Download the ${labelOf(event)} clip`}
                >
                  <DownloadIcon />
                </a>
              ) : (
                <span className="key-dl is-empty" aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>

      <audio
        ref={audioRef}
        preload="none"
        hidden
        onEnded={() => {
          setPlaying(null);
          onPlayingChange(null);
        }}
      />
    </section>
  );
}
