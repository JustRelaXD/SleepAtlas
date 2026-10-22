import { ConversationProvider } from "@elevenlabs/react";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";

import { api } from "./api";
import { AnimatedNumber } from "./components/AnimatedNumber";
import {
  CalendarHeatmap,
  HourChart,
  PatientCard,
  PatientRoster,
  RecordingLog,
  TrendChart,
} from "./components/Charts";
import { COLORS } from "./constants";
import { DropZone } from "./components/DropZone";
import { EventList } from "./components/EventList";
import { EvidencePanel } from "./components/EvidencePanel";
import { KeySounds } from "./components/KeySounds";
import { NightStrip } from "./components/NightStrip";
import { PatientIndex } from "./components/PatientIndex";
import { SummaryDialog } from "./components/SummaryDialog";
import { ViewTabs } from "./components/ViewTabs";
import { clock, fmt, labelOf } from "./format";
import { useDashboard } from "./data/useDashboard";
import {
  caseStatusLine,
  countsOf,
  loudestEvents,
  nightTitle,
  reviewedIds,
  selectedEvent,
} from "./state/selectors";
import { initialFrom, readBootstrap, reducer } from "./state/store";
import type { AudioEvent } from "./types";
import { scrollToSection } from "./ui/scroll";
import { VoiceDock } from "./voice/VoiceDock";
import { buildClientTools } from "./voice/tools";

export default function App() {
  // The served page carries its first record inline, so this init paints the
  // real dashboard. Without it (dev server), `useDashboard` boots as before.
  const boot = useMemo(readBootstrap, []);
  const [state, dispatch] = useReducer(reducer, boot, initialFrom);
  const dash = useDashboard(state, dispatch, boot !== null);
  const [muted, setMuted] = useState(false);
  const [playingEventId, setPlayingEventId] = useState<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const tools = useMemo(
    () =>
      buildClientTools({
        getState: () => stateRef.current,
        dispatch,
        actions: { openRecord: dash.openRecord, loadWhy: dash.loadWhy },
      }),
    [dash.loadWhy, dash.openRecord],
  );

  // Test hook: expose the same whitelisted handlers to the headless browser
  // without a live ElevenLabs session. Gated behind an explicit query flag.
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("voiceTest")) return;
    (window as unknown as { __sleepatlasTestTools?: unknown }).__sleepatlasTestTools = tools;
  }, [tools]);

  useEffect(() => {
    if (!state.toast) return;
    const id = state.toast.id;
    const timer = window.setTimeout(() => dispatch({ type: "CLEAR_TOAST", id }), 5200);
    return () => window.clearTimeout(timer);
  }, [state.toast]);

  const counts = countsOf(state.caseData);
  const reviewed = reviewedIds(state.caseData).size;
  const event = selectedEvent(state);
  const loudest = loudestEvents(state.caseData, 3);

  // A clip started in Key sounds is marked on the strip for as long as it plays.
  useEffect(() => setPlayingEventId(null), [state.caseData?.id]);

  const selectEvent = (chosen: AudioEvent) => {
    dispatch({ type: "SELECT", id: chosen.id });
  };

  const openEvidence = (chosen: AudioEvent) => {
    dispatch({ type: "SELECT", id: chosen.id });
    dispatch({ type: "SET_VIEW", view: "evidence" });
  };

  const inspectFromQuickPick = (chosen: AudioEvent) => {
    openEvidence(chosen);
    void dash.loadWhy(chosen.id);
  };

  const inspectFromKeySounds = (chosen: AudioEvent) => {
    openEvidence(chosen);
    scrollToSection("evidence-panel");
  };

  const showAllSounds = () => {
    dispatch({ type: "SET_FILTER", label: null });
    dispatch({ type: "SET_VIEW", view: "findings" });
    scrollToSection("findings");
  };

  return (
    <ConversationProvider
      clientTools={tools}
      isMuted={muted}
      onMutedChange={setMuted}
      onError={(message) => {
        dispatch({ type: "TOAST", text: `Voice: ${message}`, kind: "error" });
      }}
      onUnhandledClientToolCall={(call) => {
        dispatch({
          type: "TOAST",
          text: `The agent asked for an unknown tool: ${call.tool_name ?? "unknown"}`,
          kind: "error",
        });
      }}
    >
      <header className="app-header">
        <a
          className="wordmark"
          href="/"
          title="Back to the start page"
          aria-label="Back to the start page"
        >
          <svg className="wordmark-back" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M15 5.5l-6.5 6.5L15 18.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <b>SleepAtlas</b>
          <span>overnight review</span>
        </a>
      </header>

      <main className="app-shell">
        <aside className="rail">
          <div className="rail-head">
            <span>Patients</span>
            <span>{state.patients.length}</span>
          </div>
          <PatientRoster
            patients={state.patients}
            currentId={state.patient?.patient.id ?? null}
            onPick={(id) => void dash.openPatient(id)}
          />
          {state.patient ? (
            <PatientCard
              detail={state.patient}
              onSummary={() => dispatch({ type: "OPEN_SUMMARY", scope: "patient" })}
            />
          ) : null}
          {!state.patients.length && !state.booting ? (
            <p className="rail-empty">No patient records yet. Upload a recording to start one.</p>
          ) : null}
        </aside>

        <section className="workspace">
          <div className="workspace-inner">
            <div className="workspace-head" id="record-top">
              <div className="head-copy" key={state.caseData?.id ?? "empty"}>
                <div className="eyebrow">
                  {state.patient ? `Night review · ${state.patient.patient.label}` : "Patient records"}
                </div>
                <h1 id="case-title">{nightTitle(state)}</h1>
                <p id="status">{caseStatusLine(state)}</p>
              </div>
              {state.caseData ? (
                <div className="head-actions">
                  <button
                    className="quiet head-action head-summary"
                    onClick={() =>
                      dispatch({
                        type: "OPEN_SUMMARY",
                        scope: state.patient ? "patient" : "night",
                      })
                    }
                  >
                    Summary
                  </button>
                  <button
                    className="quiet head-action"
                    title="Download this night as a JSON report"
                    onClick={() => {
                      window.location.href = api.exportUrl(state.caseData!.id);
                    }}
                  >
                    Export night
                  </button>
                </div>
              ) : null}
            </div>

            {state.caseData ? (
              <div className="night-stats">
                <div className="stat"><b><AnimatedNumber value={state.caseData.events.length} /></b><span>Sounds</span></div>
                <div className="stat"><b><AnimatedNumber value={counts.Cough ?? 0} /></b><span>Coughs</span></div>
                <div className="stat"><b>{fmt(state.caseData.duration_s)}</b><span>Audio</span></div>
                <div className="stat"><b><AnimatedNumber value={reviewed} /></b><span>Reviewed</span></div>
              </div>
            ) : null}

            {state.patient || state.caseData ? (
              <div className="workspace-tabs">
                <ViewTabs view={state.view} onChange={(view) => dispatch({ type: "SET_VIEW", view })} />
                {state.caseData ? (
                  <span className="tabs-note">Click a sound to inspect it</span>
                ) : null}
              </div>
            ) : null}

            {state.view === "overview" ? (
              <div className="tab-content">
                {state.patient ? (
                  <>
                    <div className="charts" id="charts" key={state.patient.patient.id}>
                      <CalendarHeatmap
                        detail={state.patient}
                        currentCaseId={state.caseData?.id ?? null}
                        focused={state.focusChart === "calendar"}
                        onOpenNight={(caseId) => void dash.openNight(caseId, true)}
                        onPrefetch={dash.prefetchNight}
                      />
                      <div className="chart-stack">
                        <TrendChart
                          detail={state.patient}
                          currentCaseId={state.caseData?.id ?? null}
                          focused={state.focusChart === "trend"}
                          highlight={state.chartHighlight}
                          onOpenNight={(caseId) => void dash.openNight(caseId, true)}
                        />
                        <HourChart detail={state.patient} focused={state.focusChart === "hours"} />
                      </div>
                    </div>
                    <RecordingLog
                      detail={state.patient}
                      currentCaseId={state.caseData?.id ?? null}
                      onOpenNight={(caseId) => void dash.openNight(caseId, true)}
                    />
                  </>
                ) : null}

                {state.caseData && !state.patient ? (
                  <section className="panel overview-note">
                    <div className="head">
                      <span className="title">{state.caseData.filename}</span>
                      <span className="sub">{fmt(state.caseData.duration_s)}</span>
                    </div>
                    <p>
                      This recording is not linked to a patient, so there is no history to chart.
                      Open the timeline to see where the sounds fall, or browse the findings list.
                    </p>
                    <div className="overview-actions">
                      <button className="solid" onClick={() => dispatch({ type: "SET_VIEW", view: "timeline" })}>
                        Open timeline
                      </button>
                      <button onClick={() => dispatch({ type: "SET_VIEW", view: "findings" })}>
                        Browse findings
                      </button>
                    </div>
                  </section>
                ) : null}

                {!state.caseData && state.patients.length && !state.booting ? (
                  <PatientIndex
                    patients={state.patients}
                    onPick={(id) => void dash.openPatient(id)}
                  />
                ) : null}

                {!state.caseData && !state.patients.length && !state.busy && !state.booting ? (
                  <DropZone onFile={(file) => void dash.upload(file)} />
                ) : null}
                {state.busy && !state.caseData ? (
                  <div className="empty-state">
                    <div className="eyebrow">Working</div>
                    <h2>Scoring the recording</h2>
                    <p>{state.notice ?? "This machine is reading the audio. The page updates itself."}</p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {state.view === "timeline" ? (
              <div className="tab-content">
                <div className="strip-card" id="strip-card">
                  <div className="strip-head">
                    <span className="title">Night timeline</span>
                    <span className="hint">scroll to zoom · drag to pan</span>
                    <button
                      className="quiet"
                      title="Show the whole recording"
                      onClick={() => {
                        if (state.caseData) {
                          dispatch({
                            type: "SET_TIMELINE",
                            t0: 0,
                            t1: Math.max(state.caseData.duration_s, 1),
                          });
                        }
                      }}
                    >
                      Fit night
                    </button>
                  </div>
                  <NightStrip
                    data={state.caseData}
                    view={state.timeline}
                    selectedId={state.selectedId}
                    playingId={playingEventId}
                    filter={state.filter}
                    onSelect={selectEvent}
                    onViewChange={(t0, t1) => dispatch({ type: "SET_TIMELINE", t0, t1 })}
                  />
                </div>

                {event ? (
                  <div className="selection-card" key={event.id}>
                    <span
                      className="selection-dot"
                      style={{ background: COLORS[event.label] || COLORS.other }}
                    />
                    <div className="selection-copy">
                      <b>{labelOf(event)}</b>
                      <span>{clock(event.start_s)} · peak {event.peak.toFixed(2)}</span>
                    </div>
                    <button className="solid" onClick={() => openEvidence(event)}>
                      Open evidence
                    </button>
                  </div>
                ) : (
                  <p className="selection-empty">
                    Pick a marked stretch on the strip to see its time, score and clip.
                  </p>
                )}

                {state.caseData ? (
                  <KeySounds
                    key={state.caseData.id}
                    caseData={state.caseData}
                    onInspect={inspectFromKeySounds}
                    onAll={showAllSounds}
                    onPlayingChange={setPlayingEventId}
                  />
                ) : null}
              </div>
            ) : null}

            {state.view === "findings" ? (
              <div className="tab-content">
                {state.caseData ? (
                  <EventList
                    caseData={state.caseData}
                    filter={state.filter}
                    shown={state.shown}
                    selectedId={state.selectedId}
                    highlightIds={state.highlightIds}
                    onSelect={openEvidence}
                    onFilter={(label) => dispatch({ type: "SET_FILTER", label })}
                    onShowMore={() => dispatch({ type: "SHOW_MORE" })}
                  />
                ) : state.booting ? null : (
                  <div className="empty-state">
                    <div className="eyebrow">Findings</div>
                    <h2>Nothing scored yet</h2>
                    <p>Upload a night recording to see the sounds this machine finds.</p>
                  </div>
                )}
              </div>
            ) : null}

            {state.view === "evidence" ? (
              <div className="tab-content">
                <section id="evidence-panel" className="evidence-view">
                  {event ? (
                    <EvidencePanel
                      caseData={state.caseData}
                      event={event}
                      why={state.why}
                      whyLoading={state.whyLoading}
                      onLoadWhy={(eventId) => void dash.loadWhy(eventId)}
                      onReview={dash.review}
                    />
                  ) : state.booting ? null : (
                    <div className="empty-state">
                      <div className="eyebrow">Evidence</div>
                      <h2>No sound selected</h2>
                      <p>
                        Pick a sound from the timeline or findings, or start with the loudest
                        sounds in this recording.
                      </p>
                      {loudest.length ? (
                        <div className="quick-picks">
                          {loudest.map((item, index) => (
                            <button
                              key={item.id}
                              className="quick-pick"
                              style={{ animationDelay: `${Math.min(index, 4) * 40}ms` }}
                              onClick={() => inspectFromQuickPick(item)}
                            >
                              <span
                                className="selection-dot"
                                style={{ background: COLORS[item.label] || COLORS.other }}
                              />
                              <span className="quick-label">{labelOf(item)}</span>
                              <span className="quick-time">{clock(item.start_s)}</span>
                              <b>{item.peak.toFixed(2)}</b>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  )}
                </section>
              </div>
            ) : null}
          </div>
        </section>
      </main>


      <VoiceDock
        muted={muted}
        onToggleMute={() => setMuted((value) => !value)}
        toast={state.toast}
      />

      <SummaryDialog
        open={state.summary.open}
        scope={state.summary.scope}
        detail={state.patient}
        caseData={state.caseData}
        onClose={() => dispatch({ type: "CLOSE_SUMMARY" })}
        onOpenEvent={(eventId) => {
          dispatch({ type: "SELECT", id: eventId });
          dispatch({ type: "SET_VIEW", view: "evidence" });
        }}
      />
    </ConversationProvider>
  );
}
